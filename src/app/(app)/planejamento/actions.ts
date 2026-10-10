"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { primeiroDiaDoMes } from "@/lib/mes";
import { campo, opcional, parseForm } from "@/lib/parse-form";
import {
  clienteAutenticado,
  erroAmigavel,
  revalidar,
  type EstadoForm,
  type SessaoDaAcao,
} from "@/lib/acoes";
import { itensAntesDoInicio, TIPOS_ITEM, type TipoItem } from "@/lib/planejamento";

export type PlanejamentoFormState = EstadoForm;

const ROTA = "/planejamento";

function rotas(planejamentoId: string): string[] {
  return [ROTA, `${ROTA}/${planejamentoId}`];
}

/** `<input type="month">` → dia 1 daquele mês. */
function campoMes(rotulo: string) {
  return campo.customizado<string>((bruto) => {
    if (!bruto) return { erro: `${rotulo} é obrigatório.` };
    const dia = primeiroDiaDoMes(bruto);
    return dia ? { valor: dia } : { erro: `${rotulo} inválido.` };
  });
}

function listaDeNomes(nomes: string[]): string {
  const aspas = nomes.map((n) => `"${n}"`);
  return aspas.length <= 3
    ? aspas.join(", ")
    : `${aspas.slice(0, 3).join(", ")} e mais ${aspas.length - 3}`;
}

// ---------------------------------------------------------------------
// Cenários
// ---------------------------------------------------------------------

const ESQUEMA_CENARIO = {
  nome: campo.texto("Nome", { max: 80 }),
  mes_inicial: campoMes("Mês inicial"),
};

export async function createPlanejamento(
  _prev: PlanejamentoFormState,
  formData: FormData,
): Promise<PlanejamentoFormState> {
  const dados = parseForm(formData, ESQUEMA_CENARIO);
  if (typeof dados === "string") return { error: dados };

  const sessao = await clienteAutenticado();
  if ("erro" in sessao) return { error: sessao.erro };

  const { data, error } = await sessao.supabase
    .from("planejamentos")
    .insert(dados)
    .select("id")
    .single();
  if (error) return { error: erroAmigavel(error) };

  revalidar(ROTA);
  // Cenário recém-criado está vazio: o próximo passo é sempre adicionar uma
  // compra, então já abre a tela dele.
  redirect(`${ROTA}/${data.id}`);
}

export async function updatePlanejamento(
  id: string,
  _prev: PlanejamentoFormState,
  formData: FormData,
): Promise<PlanejamentoFormState> {
  const dados = parseForm(formData, ESQUEMA_CENARIO);
  if (typeof dados === "string") return { error: dados };

  const supabase = await createClient();

  const { data: itens, error: erroItens } = await supabase
    .from("planejamento_itens")
    .select("descricao, data")
    .eq("planejamento_id", id);
  if (erroItens) return { error: erroAmigavel(erroItens) };

  const antes = itensAntesDoInicio(itens ?? [], dados.mes_inicial);
  if (antes.length > 0) {
    return {
      error: `Não dá pra começar depois de ${listaDeNomes(antes)}. Mude a data ${
        antes.length === 1 ? "desse item" : "desses itens"
      } antes.`,
    };
  }

  const { error } = await supabase
    .from("planejamentos")
    .update(dados)
    .eq("id", id);
  if (error) return { error: erroAmigavel(error) };

  revalidar(...rotas(id));
  return { ok: true };
}

export async function deletePlanejamento(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("planejamentos").delete().eq("id", id);
  if (error) return { error: erroAmigavel(error) };
  revalidar(ROTA);
}

/** Copia o cenário com todos os itens — pra comparar variações. */
export async function duplicarPlanejamento(id: string) {
  const supabase = await createClient();

  const [cenarioRes, itensRes] = await Promise.all([
    supabase
      .from("planejamentos")
      .select("nome, mes_inicial")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("planejamento_itens")
      .select("tipo, descricao, valor, data, cartao_id, parcelas, mes_fim")
      .eq("planejamento_id", id),
  ]);
  if (!cenarioRes.data) return { error: "Cenário não encontrado." };
  if (itensRes.error) return { error: erroAmigavel(itensRes.error) };

  const { data: novo, error } = await supabase
    .from("planejamentos")
    .insert({
      nome: `${cenarioRes.data.nome} (cópia)`,
      mes_inicial: cenarioRes.data.mes_inicial,
    })
    .select("id")
    .single();
  if (error) return { error: erroAmigavel(error) };

  const itens = itensRes.data ?? [];
  if (itens.length > 0) {
    const { error: erroCopia } = await supabase
      .from("planejamento_itens")
      .insert(itens.map((i) => ({ ...i, planejamento_id: novo.id })));
    if (erroCopia) {
      // Sem os itens a cópia não serve pra nada — desfaz em vez de deixar um
      // cenário vazio com nome de cópia.
      await supabase.from("planejamentos").delete().eq("id", novo.id);
      return { error: erroAmigavel(erroCopia) };
    }
  }

  revalidar(ROTA);
}

// ---------------------------------------------------------------------
// Itens simulados
// ---------------------------------------------------------------------

const ESQUEMA_ITEM_BASE = {
  descricao: campo.texto("Descrição", { max: 120 }),
  valor: campo.dinheiro("Valor"),
};

type LinhaItem = {
  tipo: TipoItem;
  descricao: string;
  valor: number;
  data: string;
  cartao_id: string | null;
  parcelas: number | null;
  mes_fim: string | null;
};

/**
 * Lê o item do formulário. Os campos dependem do tipo, e só os do tipo
 * escolhido viram coluna — os outros vão nulos, que é o que o `check` da
 * migration 0019 exige.
 */
async function montarItem(
  supabase: SessaoDaAcao,
  planejamentoId: string,
  tipo: TipoItem,
  formData: FormData,
): Promise<LinhaItem | string> {
  const base = parseForm(formData, ESQUEMA_ITEM_BASE);
  if (typeof base === "string") return base;

  let linha: LinhaItem;
  if (tipo === "avista") {
    const r = parseForm(formData, { mes: campoMes("Mês") });
    if (typeof r === "string") return r;
    linha = { ...base, tipo, data: r.mes, cartao_id: null, parcelas: null, mes_fim: null };
  } else if (tipo === "parcelada") {
    const r = parseForm(formData, {
      cartao_id: campo.texto("Cartão"),
      parcelas: campo.inteiro("Parcelas", { min: 1, max: 60 }),
      data_compra: campo.data("Data da compra"),
    });
    if (typeof r === "string") return r;
    const { data: cartao } = await supabase
      .from("cartoes")
      .select("id")
      .eq("id", r.cartao_id)
      .eq("ativo", true)
      .maybeSingle();
    if (!cartao) return "Escolha um cartão ativo.";
    linha = {
      ...base,
      tipo,
      data: r.data_compra,
      cartao_id: r.cartao_id,
      parcelas: r.parcelas,
      mes_fim: null,
    };
  } else {
    const r = parseForm(formData, {
      mes_inicio: campoMes("Mês de início"),
      mes_fim: opcional(campoMes("Mês de fim")),
    });
    if (typeof r === "string") return r;
    if (r.mes_fim && r.mes_fim < r.mes_inicio) {
      return "O mês de fim não pode ser antes do início.";
    }
    linha = {
      ...base,
      tipo,
      data: r.mes_inicio,
      cartao_id: null,
      parcelas: null,
      mes_fim: r.mes_fim,
    };
  }

  const { data: cenario } = await supabase
    .from("planejamentos")
    .select("mes_inicial")
    .eq("id", planejamentoId)
    .maybeSingle();
  if (!cenario) return "Cenário não encontrado.";
  if (itensAntesDoInicio([linha], cenario.mes_inicial).length > 0) {
    return "A compra não pode ser antes do mês inicial do cenário.";
  }

  return linha;
}

export async function createItemPlanejamento(
  planejamentoId: string,
  _prev: PlanejamentoFormState,
  formData: FormData,
): Promise<PlanejamentoFormState> {
  const tipo = parseForm(formData, { tipo: campo.umDe("Tipo", TIPOS_ITEM) });
  if (typeof tipo === "string") return { error: tipo };

  const sessao = await clienteAutenticado();
  if ("erro" in sessao) return { error: sessao.erro };

  const linha = await montarItem(sessao.supabase, planejamentoId, tipo.tipo, formData);
  if (typeof linha === "string") return { error: linha };

  const { error } = await sessao.supabase
    .from("planejamento_itens")
    .insert({ ...linha, planejamento_id: planejamentoId });
  if (error) return { error: erroAmigavel(error) };

  revalidar(...rotas(planejamentoId));
  return { ok: true };
}

/**
 * Editar não troca o tipo: o tipo vem da linha salva, não do formulário.
 * Pra trocar, exclui e cria outro.
 */
export async function updateItemPlanejamento(
  planejamentoId: string,
  itemId: string,
  _prev: PlanejamentoFormState,
  formData: FormData,
): Promise<PlanejamentoFormState> {
  const supabase = await createClient();

  const { data: atual } = await supabase
    .from("planejamento_itens")
    .select("tipo")
    .eq("id", itemId)
    .maybeSingle();
  if (!atual) return { error: "Compra simulada não encontrada." };

  const linha = await montarItem(supabase, planejamentoId, atual.tipo as TipoItem, formData);
  if (typeof linha === "string") return { error: linha };

  const { error } = await supabase
    .from("planejamento_itens")
    .update(linha)
    .eq("id", itemId);
  if (error) return { error: erroAmigavel(error) };

  revalidar(...rotas(planejamentoId));
  return { ok: true };
}

export async function deleteItemPlanejamento(
  planejamentoId: string,
  itemId: string,
) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("planejamento_itens")
    .delete()
    .eq("id", itemId);
  if (error) return { error: erroAmigavel(error) };
  revalidar(...rotas(planejamentoId));
}
