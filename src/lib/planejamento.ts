import {
  mesDaParcela,
  mesPrimeiraParcela,
  parcelaNoMes,
  type CompraCartaoInfo,
} from "@/lib/cartao-calc";
import { buildMes, vigenteNoMes, type MesRef } from "@/lib/mes";
import {
  calcularSaldoMes,
  type ContaRecorrente,
  type DadosSaldo,
  type LancamentoSaldo,
} from "@/lib/sobra-calc";

/**
 * Planejamento de gastos: "e se a gente comprasse isso?".
 *
 * Um cenário não copia a situação real — guarda só as compras simuladas. A
 * tela carrega os dados de verdade (`carregarDadosSaldo`), este módulo
 * converte cada item no formato que `calcularSaldoMes` já entende e roda a
 * fórmula duas vezes: sem e com os itens. Como é a mesma fórmula do
 * dashboard, a simulação nunca discorda dele.
 *
 * Tudo aqui é puro — nenhum acesso ao banco — pra poder ser testado.
 *
 * Spec: docs/superpowers/specs/2026-10-10-planejamento-de-gastos-design.md
 */

/** Janela fixa de cada cenário: o mês inicial + 11. */
export const MESES_DO_PLANEJAMENTO = 12;

export const TIPOS_ITEM = ["avista", "parcelada", "mensal"] as const;
export type TipoItem = (typeof TIPOS_ITEM)[number];

export const TIPO_ITEM_LABEL: Record<TipoItem, string> = {
  avista: "À vista",
  parcelada: "Parcelada no cartão",
  mensal: "Gasto mensal",
};

/**
 * Linha de `planejamento_itens`. `valor` e `data` mudam de sentido por tipo
 * (ver a migration 0019):
 * - avista: valor total; data = dia 1 do mês em que sai;
 * - parcelada: valor TOTAL; data = data da compra;
 * - mensal: valor de cada mês; data = dia 1 do mês de início.
 */
export type ItemPlanejamento = {
  id: string;
  tipo: TipoItem;
  descricao: string;
  valor: number | string;
  data: string;
  cartao_id: string | null;
  parcelas: number | null;
  mes_fim: string | null;
};

/**
 * Prefixo dos ids dos itens convertidos. Garante que um gasto mensal
 * simulado nunca seja confundido com uma conta fixa real já paga no mapa de
 * pagamentos de `calcularSaldoMes`.
 */
export const PREFIXO_SIMULADO = "sim:";

/** Por que um item ficou de fora da conta. */
export type ForaDaConta = "cartao_inativo";

function cartaoDoItem(dados: DadosSaldo, item: ItemPlanejamento) {
  return item.cartao_id
    ? dados.cartoes.find((c) => c.id === item.cartao_id)
    : undefined;
}

/**
 * Itens que não entram na conta e o motivo. Hoje só um caso: parcelada num
 * cartão que não está entre os ativos — `carregarDadosSaldo` só traz cartões
 * ativos, então sem este aviso o item sumiria da soma calado.
 */
export function itensForaDaConta(
  dados: DadosSaldo,
  itens: ItemPlanejamento[],
): Map<string, ForaDaConta> {
  const fora = new Map<string, ForaDaConta>();
  for (const item of itens) {
    if (item.tipo === "parcelada" && !cartaoDoItem(dados, item)) {
      fora.set(item.id, "cartao_inativo");
    }
  }
  return fora;
}

/**
 * Devolve um conjunto de dados NOVO com os itens simulados somados aos
 * reais. Não altera `dados` — a mesma base é usada pra sobra real.
 */
export function aplicarItens(
  dados: DadosSaldo,
  itens: ItemPlanejamento[],
): DadosSaldo {
  const fora = itensForaDaConta(dados, itens);
  const lancamentos: LancamentoSaldo[] = [];
  const contas: ContaRecorrente[] = [];
  const compras: CompraCartaoInfo[] = [];

  for (const item of itens) {
    if (fora.has(item.id)) continue;
    const id = `${PREFIXO_SIMULADO}${item.id}`;
    const valor = Number(item.valor);
    switch (item.tipo) {
      case "avista":
        lancamentos.push({
          tipo: "despesa_avulsa",
          valor,
          data_referencia: item.data,
          conta_recorrente_id: null,
        });
        break;
      case "parcelada":
        compras.push({
          id,
          cartao_id: item.cartao_id!,
          descricao: item.descricao,
          valor_total: valor,
          data_compra: item.data,
          parcelas: item.parcelas ?? 1,
          parcelas_ja_pagas: 0,
          categoria: null,
        });
        break;
      case "mensal":
        contas.push({
          id,
          valor_previsto: valor,
          inicio_vigencia: item.data,
          // Dia 1 do mês de fim basta: `vigenteNoMes` compara
          // `fim_vigencia >= primeiroDia`, então o mês de fim conta inteiro.
          fim_vigencia: item.mes_fim,
        });
        break;
    }
  }

  return {
    ...dados,
    lancamentos: [...dados.lancamentos, ...lancamentos],
    contas: [...dados.contas, ...contas],
    compras: [...dados.compras, ...compras],
  };
}

/** Quanto um item pesa num mês, pra o detalhe "Celular 3/10 — R$ 250". */
export type ItemNoMes = {
  itemId: string;
  descricao: string;
  /** "À vista", "3/10" ou "Mensal". */
  rotulo: string;
  valor: number;
};

/**
 * Peso de cada item num mês, calculado a partir dos próprios itens (não
 * extraído do total). Pra parcelada passa pelo mesmo `parcelaNoMes` da
 * fatura, então bate com o que `calcularSaldoMes` somou.
 */
export function itensNoMes(
  dados: DadosSaldo,
  itens: ItemPlanejamento[],
  mes: MesRef,
): ItemNoMes[] {
  const fora = itensForaDaConta(dados, itens);
  const saida: ItemNoMes[] = [];
  for (const item of itens) {
    if (fora.has(item.id)) continue;
    const valor = Number(item.valor);
    const base = { itemId: item.id, descricao: item.descricao };
    switch (item.tipo) {
      case "avista":
        if (item.data >= mes.primeiroDia && item.data <= mes.ultimoDia) {
          saida.push({ ...base, rotulo: "À vista", valor });
        }
        break;
      case "parcelada": {
        const info = parcelaNoMes(
          {
            id: item.id,
            cartao_id: item.cartao_id!,
            descricao: item.descricao,
            valor_total: valor,
            data_compra: item.data,
            parcelas: item.parcelas ?? 1,
            categoria: null,
          },
          cartaoDoItem(dados, item),
          mes,
        );
        if (info) {
          saida.push({
            ...base,
            rotulo: `${info.numero}/${info.total}`,
            valor: info.valor,
          });
        }
        break;
      }
      case "mensal":
        if (
          vigenteNoMes(
            { inicio_vigencia: item.data, fim_vigencia: item.mes_fim },
            mes,
          )
        ) {
          saida.push({ ...base, rotulo: "Mensal", valor });
        }
        break;
    }
  }
  return saida;
}

export type MesSimulado = {
  mes: MesRef;
  /** Sobra só com os dados reais. */
  sobraReal: number;
  /** Sobra com as compras simuladas. */
  sobraSimulada: number;
  /** Quanto a simulação tira do mês (`sobraReal - sobraSimulada`). */
  impacto: number;
  itens: ItemNoMes[];
  negativo: boolean;
};

function centavos(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Sobra de cada mês da janela, sem e com os itens simulados. */
export function simular(
  dados: DadosSaldo,
  itens: ItemPlanejamento[],
  meses: MesRef[],
): MesSimulado[] {
  const comItens = aplicarItens(dados, itens);
  return meses.map((mes) => {
    const sobraReal = centavos(calcularSaldoMes(dados, mes).saldo);
    const sobraSimulada = centavos(calcularSaldoMes(comItens, mes).saldo);
    return {
      mes,
      sobraReal,
      sobraSimulada,
      impacto: centavos(sobraReal - sobraSimulada),
      itens: itensNoMes(dados, itens, mes),
      negativo: sobraSimulada < 0,
    };
  });
}

export type ResumoSimulacao = {
  mesesNegativos: number;
  /** Mês de menor sobra simulada; null só se a janela estiver vazia. */
  piorMes: MesSimulado | null;
};

export function resumir(meses: MesSimulado[]): ResumoSimulacao {
  let piorMes: MesSimulado | null = null;
  for (const m of meses) {
    if (!piorMes || m.sobraSimulada < piorMes.sobraSimulada) piorMes = m;
  }
  return {
    mesesNegativos: meses.filter((m) => m.negativo).length,
    piorMes,
  };
}

/** Os `quantos` meses a partir de `inicio`. */
export function janelaDeMeses(inicio: MesRef, quantos: number): MesRef[] {
  return Array.from({ length: quantos }, (_, i) => mesDaParcela(inicio, i));
}

const MESES_CURTOS = [
  "jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez",
];

/** "out/2026". */
export function rotuloMesCurto(mes: MesRef): string {
  return `${MESES_CURTOS[mes.mes - 1]}/${mes.ano}`;
}

/** MesRef de uma data ISO qualquer (o dia é ignorado). */
export function mesDaData(iso: string): MesRef {
  return buildMes(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)));
}

/**
 * Último mês em que o item pesa, ou `null` quando não tem fim (mensal sem
 * mês de fim). É o que a lista usa pra avisar "termina em mai/2028" quando o
 * item passa da janela.
 */
export function ultimoMesDoItem(
  item: ItemPlanejamento,
  cartao: { dia_fechamento: number; dia_vencimento: number } | undefined,
): MesRef | null {
  switch (item.tipo) {
    case "avista":
      return mesDaData(item.data);
    case "parcelada":
      return mesDaParcela(
        mesPrimeiraParcela(item.data, cartao),
        (item.parcelas ?? 1) - 1,
      );
    case "mensal":
      return item.mes_fim ? mesDaData(item.mes_fim) : null;
  }
}

/**
 * Itens que começam antes de `mesInicialISO`. Item não pode começar antes do
 * cenário; isso barra também mudar o mês inicial pra depois de itens que já
 * existem. Pra parcelada vale o mês da data da compra.
 */
export function itensAntesDoInicio(
  itens: Pick<ItemPlanejamento, "data" | "descricao">[],
  mesInicialISO: string,
): string[] {
  const chave = mesInicialISO.slice(0, 7);
  return itens
    .filter((i) => i.data.slice(0, 7) < chave)
    .map((i) => i.descricao);
}
