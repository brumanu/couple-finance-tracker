"use server";

import { after } from "next/server";
import { avisarCompra } from "@/lib/push/aviso-compra-server";
import { clienteAutenticado, erroAmigavel, revalidar } from "@/lib/acoes";
import { QUEM_CASAL } from "@/lib/membros";
import type { ItemConferido } from "@/lib/conferencia-fatura";

/**
 * Cadastra de uma vez as compras marcadas na conferência de fatura.
 *
 * Diferente de `createCompra`, os dados não chegam por FormData: a tela monta
 * a lista em memória (uma linha por compra marcada) e manda o array. Por isso
 * a validação é refeita aqui — o navegador não é fonte confiável.
 *
 * Tudo ou nada: as compras vão num único `insert`, que o PostgREST executa
 * numa transação. Se uma linha falhar (categoria de outro casal, check do
 * banco), nenhuma entra, e o usuário corrige e manda de novo sem achar
 * metade da fatura cadastrada.
 */

const MAX_ITENS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function dataValida(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mes < 1 || mes > 12) return false;
  return dia >= 1 && dia <= new Date(ano, mes, 0).getDate();
}

/** Mensagem de erro do item, ou null se estiver ok. */
function validarItem(item: ItemConferido): string | null {
  const descricao = typeof item?.descricao === "string" ? item.descricao.trim() : "";
  const rotulo = descricao ? `"${descricao.slice(0, 40)}"` : "Uma das compras";
  if (!descricao) return `${rotulo}: a descrição está vazia.`;
  if (descricao.length > 200) return `${rotulo}: descrição com mais de 200 caracteres.`;

  const v = item.valor_total;
  // Duas casas: o valor vem de conta feita no navegador (parcela × total), e
  // um 0.1 + 0.2 qualquer não pode virar centavo fantasma no banco.
  if (
    typeof v !== "number" ||
    !Number.isFinite(v) ||
    v <= 0 ||
    Math.abs(Math.round(v * 100) - v * 100) > 1e-6
  ) {
    return `${rotulo}: valor inválido.`;
  }
  if (typeof item.data_compra !== "string" || !dataValida(item.data_compra)) {
    return `${rotulo}: data da compra inválida.`;
  }
  if (!Number.isInteger(item.parcelas) || item.parcelas < 1 || item.parcelas > 60) {
    return `${rotulo}: parcelas devem estar entre 1 e 60.`;
  }
  if (item.categoria_id !== null && (typeof item.categoria_id !== "string" || !UUID.test(item.categoria_id))) {
    return `${rotulo}: categoria inválida.`;
  }
  if (
    item.quem_gastou !== null &&
    item.quem_gastou !== QUEM_CASAL &&
    (typeof item.quem_gastou !== "string" || !UUID.test(item.quem_gastou))
  ) {
    return `${rotulo}: "quem gastou" inválido.`;
  }
  return null;
}

export async function cadastrarComprasConferidas(
  cartaoId: string,
  itens: ItemConferido[],
): Promise<{ error?: string; ok?: boolean; quantidade?: number }> {
  const sessao = await clienteAutenticado();
  if ("erro" in sessao) return { error: sessao.erro };
  const { supabase, userId } = sessao;

  if (typeof cartaoId !== "string" || !UUID.test(cartaoId)) {
    return { error: "Cartão inválido." };
  }
  if (!Array.isArray(itens) || itens.length === 0) {
    return { error: "Marque pelo menos uma compra." };
  }
  if (itens.length > MAX_ITENS) {
    return { error: `No máximo ${MAX_ITENS} compras por vez.` };
  }
  for (const item of itens) {
    const erro = validarItem(item);
    if (erro) return { error: erro };
  }

  // As três consultas são independentes; as de categoria e profile buscam o
  // lote inteiro de uma vez em vez de uma ida ao banco por compra, como
  // `resolverClassificacao` faria. A RLS limita tudo ao casal: id de outro
  // casal simplesmente não volta e cai no "inválido" abaixo.
  const idsCategoria = [...new Set(itens.map((i) => i.categoria_id).filter((id): id is string => !!id))];
  const idsPerfil = [
    ...new Set(
      itens
        .map((i) => i.quem_gastou)
        .filter((q): q is string => !!q && q !== QUEM_CASAL),
    ),
  ];

  const [cartaoRes, categoriasRes, perfisRes] = await Promise.all([
    supabase.from("cartoes").select("id").eq("id", cartaoId).maybeSingle(),
    idsCategoria.length > 0
      ? supabase.from("categorias").select("id, nome").in("id", idsCategoria)
      : Promise.resolve({ data: [] as { id: string; nome: string }[], error: null }),
    idsPerfil.length > 0
      ? supabase.from("profiles").select("id").in("id", idsPerfil)
      : Promise.resolve({ data: [] as { id: string }[], error: null }),
  ]);
  if (cartaoRes.error) return { error: erroAmigavel(cartaoRes.error) };
  if (!cartaoRes.data) return { error: "Cartão não encontrado." };
  if (categoriasRes.error) return { error: erroAmigavel(categoriasRes.error) };
  if (perfisRes.error) return { error: erroAmigavel(perfisRes.error) };

  const nomeDaCategoria = new Map((categoriasRes.data ?? []).map((c) => [c.id, c.nome]));
  const perfis = new Set((perfisRes.data ?? []).map((p) => p.id));

  const linhas = [];
  for (const item of itens) {
    const descricao = item.descricao.trim();
    if (item.categoria_id && !nomeDaCategoria.has(item.categoria_id)) {
      return { error: `"${descricao.slice(0, 40)}": a categoria não existe mais. Recarregue a página.` };
    }
    if (item.quem_gastou && item.quem_gastou !== QUEM_CASAL && !perfis.has(item.quem_gastou)) {
      return { error: `"${descricao.slice(0, 40)}": "quem gastou" inválido.` };
    }
    linhas.push({
      cartao_id: cartaoId,
      descricao,
      valor_total: Math.round(item.valor_total * 100) / 100,
      data_compra: item.data_compra,
      parcelas: item.parcelas,
      parcelas_ja_pagas: 0,
      // `categoria` é a coluna texto legada; fica em sincronia com o id,
      // como faz `resolverCategoria` nos cadastros um a um.
      categoria_id: item.categoria_id,
      categoria: item.categoria_id ? nomeDaCategoria.get(item.categoria_id)! : null,
      quem_gastou: item.quem_gastou,
    });
  }

  const { error } = await supabase.from("compras_cartao").insert(linhas);
  if (error) return { error: erroAmigavel(error) };

  revalidar(
    `/cartoes/${cartaoId}`,
    `/cartoes/${cartaoId}/conferir`,
    "/cartoes",
    "/relatorios/compras-do-mes",
    "/",
  );

  const valor =
    Math.round(linhas.reduce((s, l) => s + l.valor_total * 100, 0)) / 100;
  after(() =>
    avisarCompra(supabase, userId, {
      tipo: "lote",
      cartaoId,
      quantidade: linhas.length,
      valor,
    }),
  );

  return { ok: true, quantidade: linhas.length };
}
