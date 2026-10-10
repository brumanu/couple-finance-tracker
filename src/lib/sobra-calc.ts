import { vigenteNoMes, type MesRef } from "@/lib/mes";
import {
  faturaDoMes,
  type CompraCartaoInfo,
  type AssinaturaCartaoInfo,
} from "@/lib/cartao-calc";

/**
 * A conta de "quanto sobra no mês" nasceu dentro do dashboard. Como outras
 * telas precisam do mesmo número (a lista de compras futuras, por exemplo),
 * a fórmula mora aqui — em duas camadas:
 *
 * - `calcularSaldoMes`: pura, recebe os dados já carregados. É o que o
 *   dashboard usa, já que ele carrega tudo pra montar os outros cards.
 * - `getSaldoMensal` (em `@/lib/sobra`): busca no banco e chama a pura. É o
 *   que telas que só querem o saldo usam, sem replicar seis queries.
 *
 * As duas compartilham a fórmula, então o número nunca diverge entre telas.
 */

export type RendaFixa = {
  valor_previsto: number | string;
  inicio_vigencia: string;
  fim_vigencia: string | null;
};

export type ContaRecorrente = {
  id: string;
  valor_previsto: number | string;
  inicio_vigencia: string;
  fim_vigencia: string | null;
};

export type LancamentoSaldo = {
  tipo: string;
  valor: number | string;
  data_referencia: string;
  conta_recorrente_id: string | null;
};

export type CartaoSaldo = {
  id: string;
  dia_fechamento: number;
  dia_vencimento: number;
};

export type DadosSaldo = {
  rendas: RendaFixa[];
  contas: ContaRecorrente[];
  lancamentos: LancamentoSaldo[];
  cartoes: CartaoSaldo[];
  compras: CompraCartaoInfo[];
  assinaturas: AssinaturaCartaoInfo[];
};

export type SaldoMes = {
  totalRenda: number;
  totalRendaExtra: number;
  totalContasRec: number;
  totalCartoes: number;
  totalDespesas: number;
  saldo: number;
};

/**
 * Soma os pagamentos de conta fixa do mês cuja conta não está mais entre as
 * vigentes — porque foi desativada, excluída (o FK vira null) ou saiu de
 * vigência depois do pagamento.
 *
 * Sem isso o dinheiro que saiu de fato some dos totais quando o casal
 * desativa a conta meses depois, e a sobra de um mês já fechado muda sozinha.
 */
export function totalContasOrfas(
  lancsMes: LancamentoSaldo[],
  contasVigentes: { id: string }[],
): number {
  const vigentes = new Set(contasVigentes.map((c) => c.id));
  return lancsMes
    .filter(
      (l) =>
        l.tipo === "conta_fixa" &&
        (!l.conta_recorrente_id || !vigentes.has(l.conta_recorrente_id)),
    )
    .reduce((s, l) => s + Number(l.valor), 0);
}

/** Fórmula do saldo do mês. Pura — não toca no banco. */
export function calcularSaldoMes(
  dados: DadosSaldo,
  mesRef: MesRef,
): SaldoMes {
  const lancsMes = dados.lancamentos.filter(
    (l) =>
      l.data_referencia >= mesRef.primeiroDia &&
      l.data_referencia <= mesRef.ultimoDia,
  );
  const contasMes = dados.contas.filter((c) => vigenteNoMes(c, mesRef));
  // Rendas seguem a mesma regra das contas: só entram nos meses em que
  // valem. É isso que faz a projeção dos próximos meses já contar um emprego
  // que começa lá na frente — e não contar nos meses anteriores a ele.
  const rendasMes = dados.rendas.filter((r) => vigenteNoMes(r, mesRef));

  // Conta fixa já paga vale o valor real do pagamento, não o previsto.
  const pagosMes = new Map<string, LancamentoSaldo>();
  for (const l of lancsMes) {
    if (l.tipo === "conta_fixa" && l.conta_recorrente_id) {
      pagosMes.set(l.conta_recorrente_id, l);
    }
  }

  const totalRendaFixa = rendasMes.reduce(
    (s, r) => s + Number(r.valor_previsto),
    0,
  );
  const totalContasRec =
    contasMes.reduce((s, c) => {
      const pago = pagosMes.get(c.id);
      return s + (pago ? Number(pago.valor) : Number(c.valor_previsto));
    }, 0) + totalContasOrfas(lancsMes, contasMes);
  const totalCartoes = dados.cartoes.reduce(
    (s, c) =>
      s +
      faturaDoMes(
        {
          id: c.id,
          dia_fechamento: c.dia_fechamento,
          dia_vencimento: c.dia_vencimento,
        },
        dados.compras,
        mesRef,
        dados.assinaturas,
      ).total,
    0,
  );
  const totalDespesas = lancsMes
    .filter((l) => l.tipo === "despesa_avulsa")
    .reduce((s, l) => s + Number(l.valor), 0);
  const totalRendaExtra = lancsMes
    .filter((l) => l.tipo === "renda_extra")
    .reduce((s, l) => s + Number(l.valor), 0);
  const totalRenda = totalRendaFixa + totalRendaExtra;

  return {
    totalRenda,
    totalRendaExtra,
    totalContasRec,
    totalCartoes,
    totalDespesas,
    saldo: totalRenda - totalContasRec - totalCartoes - totalDespesas,
  };
}

