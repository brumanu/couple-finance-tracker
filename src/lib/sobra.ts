import "server-only";
import { createClient } from "@/lib/supabase/server";
import { mesProximo, type MesRef } from "@/lib/mes";
import type { CompraCartaoInfo, AssinaturaCartaoInfo } from "@/lib/cartao-calc";
import {
  calcularSaldoMes,
  type CartaoSaldo,
  type ContaRecorrente,
  type DadosSaldo,
  type LancamentoSaldo,
  type RendaFixa,
  type SaldoMes,
} from "@/lib/sobra-calc";

/**
 * O lado de banco da sobra. A fórmula (pura) mora em `@/lib/sobra-calc` —
 * separada pra poder ser testada e usada pelo planejamento de gastos sem
 * arrastar `server-only` e o cliente do Supabase junto. Este módulo
 * reexporta tudo de lá, então quem importava de `@/lib/sobra` não muda.
 */
export * from "@/lib/sobra-calc";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * As seis consultas que alimentam `calcularSaldoMes`, pra uma janela de
 * `quantosMeses` meses a partir de `inicio`.
 *
 * Separada de `getSaldoMensal` pro planejamento de gastos, que precisa dos
 * dados crus pra aplicar as compras simuladas por cima antes de calcular — e
 * precisa que sejam exatamente as mesmas consultas, senão a simulação
 * discordaria do dashboard.
 */
export async function carregarDadosSaldo(
  inicio: MesRef,
  quantosMeses: number,
): Promise<{ meses: MesRef[]; dados: DadosSaldo }> {
  const meses: MesRef[] = [];
  let cursor = inicio;
  for (let i = 0; i < quantosMeses; i += 1) {
    meses.push(cursor);
    cursor = mesProximo(cursor);
  }
  const primeiroDia = meses[0].primeiroDia;
  const ultimoDia = meses[meses.length - 1].ultimoDia;

  // Compra feita há mais de 60 meses (máximo de parcelas) antes do primeiro
  // mês da janela não pode ter parcela ativa nela.
  const cutoff = new Date(meses[0].ano, meses[0].mes - 1 - 60, 1);
  const comprasCutoff = `${cutoff.getFullYear()}-${pad2(cutoff.getMonth() + 1)}-01`;

  const supabase = await createClient();
  const [rendasRes, contasRes, lancRes, cartoesRes, comprasRes, assinRes] =
    await Promise.all([
      supabase
        .from("rendas")
        .select("valor_previsto, inicio_vigencia, fim_vigencia")
        .eq("ativa", true)
        .or(`fim_vigencia.is.null,fim_vigencia.gte.${primeiroDia}`),
      supabase
        .from("contas_recorrentes")
        .select("id, valor_previsto, inicio_vigencia, fim_vigencia")
        .eq("ativa", true)
        .or(`fim_vigencia.is.null,fim_vigencia.gte.${primeiroDia}`),
      supabase
        .from("lancamentos")
        .select("tipo, valor, data_referencia, conta_recorrente_id")
        .gte("data_referencia", primeiroDia)
        .lte("data_referencia", ultimoDia),
      supabase
        .from("cartoes")
        .select("id, dia_fechamento, dia_vencimento")
        .eq("ativo", true),
      supabase
        .from("compras_cartao")
        .select(
          "id, cartao_id, descricao, valor_total, data_compra, parcelas, parcelas_ja_pagas, categoria",
        )
        .gte("data_compra", comprasCutoff),
      supabase
        .from("assinaturas_cartao")
        .select(
          "id, cartao_id, descricao, valor_mensal, categoria, inicio_vigencia, fim_vigencia, ativa",
        )
        .eq("ativa", true),
    ]);

  const dados: DadosSaldo = {
    rendas: (rendasRes.data ?? []) as RendaFixa[],
    contas: (contasRes.data ?? []) as ContaRecorrente[],
    lancamentos: (lancRes.data ?? []) as LancamentoSaldo[],
    cartoes: (cartoesRes.data ?? []) as CartaoSaldo[],
    compras: (comprasRes.data ?? []) as CompraCartaoInfo[],
    assinaturas: (assinRes.data ?? []) as AssinaturaCartaoInfo[],
  };

  return { meses, dados };
}

/**
 * Saldo de cada um dos `quantosMeses` meses a partir de `inicio`. Faz as
 * queries por conta — pra telas que só querem o número da sobra.
 */
export async function getSaldoMensal(
  inicio: MesRef,
  quantosMeses: number,
): Promise<{ mes: MesRef; saldo: SaldoMes }[]> {
  const { meses, dados } = await carregarDadosSaldo(inicio, quantosMeses);
  return meses.map((mes) => ({ mes, saldo: calcularSaldoMes(dados, mes) }));
}
