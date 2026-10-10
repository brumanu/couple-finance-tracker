import { describe, expect, it } from "vitest";
import { buildMes } from "./mes";
import type { DadosSaldo } from "./sobra-calc";
import {
  aplicarItens,
  itensAntesDoInicio,
  itensForaDaConta,
  janelaDeMeses,
  resumir,
  simular,
  ultimoMesDoItem,
  type ItemPlanejamento,
} from "./planejamento";

// Cartão "fecha 10, vence 17": compra até dia 10 cai na fatura do próprio
// mês; depois disso, na do mês seguinte.
const NUBANK = { id: "nubank", dia_fechamento: 10, dia_vencimento: 17 };

function base(extra: Partial<DadosSaldo> = {}): DadosSaldo {
  return {
    rendas: [
      { valor_previsto: 5000, inicio_vigencia: "2020-01-01", fim_vigencia: null },
    ],
    contas: [
      {
        id: "aluguel",
        valor_previsto: 2000,
        inicio_vigencia: "2020-01-01",
        fim_vigencia: null,
      },
    ],
    lancamentos: [],
    cartoes: [NUBANK],
    compras: [],
    assinaturas: [],
    ...extra,
  };
}

function item(extra: Partial<ItemPlanejamento>): ItemPlanejamento {
  return {
    id: "i1",
    tipo: "avista",
    descricao: "Celular",
    valor: 1000,
    data: "2026-11-01",
    cartao_id: null,
    parcelas: null,
    mes_fim: null,
    ...extra,
  };
}

const JANELA = janelaDeMeses(buildMes(2026, 10), 12);

function impactoPorMes(itens: ItemPlanejamento[], dados = base()) {
  return Object.fromEntries(
    simular(dados, itens, JANELA).map((m) => [m.mes.chave, m.impacto]),
  );
}

describe("janelaDeMeses", () => {
  it("atravessa a virada do ano", () => {
    expect(JANELA.map((m) => m.chave)).toEqual([
      "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03",
      "2027-04", "2027-05", "2027-06", "2027-07", "2027-08", "2027-09",
    ]);
  });
});

describe("simular", () => {
  it("à vista sai inteira no mês e em nenhum outro", () => {
    const impacto = impactoPorMes([item({})]);
    expect(impacto["2026-11"]).toBe(1000);
    const outros = Object.entries(impacto).filter(([k]) => k !== "2026-11");
    expect(outros.every(([, v]) => v === 0)).toBe(true);
  });

  it("parcelada até o fechamento começa na fatura do próprio mês", () => {
    const impacto = impactoPorMes([
      item({ tipo: "parcelada", data: "2026-10-10", cartao_id: "nubank", parcelas: 3, valor: 300 }),
    ]);
    expect(impacto["2026-10"]).toBe(100);
    expect(impacto["2026-12"]).toBe(100);
    expect(impacto["2027-01"]).toBe(0);
  });

  it("parcelada depois do fechamento começa no mês seguinte", () => {
    const impacto = impactoPorMes([
      item({ tipo: "parcelada", data: "2026-10-11", cartao_id: "nubank", parcelas: 3, valor: 300 }),
    ]);
    expect(impacto["2026-10"]).toBe(0);
    expect(impacto["2026-11"]).toBe(100);
    expect(impacto["2027-01"]).toBe(100);
    expect(impacto["2027-02"]).toBe(0);
  });

  it("parcelas somam exatamente o total, mesmo com centavos quebrados", () => {
    const meses = simular(
      base(),
      [item({ tipo: "parcelada", data: "2026-10-01", cartao_id: "nubank", parcelas: 10, valor: 1000.05 })],
      JANELA,
    );
    const soma = meses.reduce((s, m) => s + m.impacto, 0);
    expect(Math.round(soma * 100) / 100).toBe(1000.05);
    expect(meses.filter((m) => m.impacto > 0)).toHaveLength(10);
  });

  it("mensal sem fim vale em todos os meses a partir do início", () => {
    const impacto = impactoPorMes([
      item({ tipo: "mensal", data: "2027-01-01", valor: 120 }),
    ]);
    expect(impacto["2026-12"]).toBe(0);
    expect(impacto["2027-01"]).toBe(120);
    expect(impacto["2027-09"]).toBe(120);
  });

  it("mensal com fim conta o mês de fim inteiro e para depois dele", () => {
    const impacto = impactoPorMes([
      item({ tipo: "mensal", data: "2027-01-01", mes_fim: "2027-03-01", valor: 120 }),
    ]);
    expect(impacto["2027-03"]).toBe(120);
    expect(impacto["2027-04"]).toBe(0);
  });

  it("sobra real − impacto = sobra com simulação, e o detalhe bate com o impacto", () => {
    const itens = [
      item({ id: "a", valor: 500 }),
      item({ id: "b", tipo: "parcelada", data: "2026-10-20", cartao_id: "nubank", parcelas: 4, valor: 999.99 }),
      item({ id: "c", tipo: "mensal", data: "2026-12-01", valor: 89.9 }),
    ];
    for (const m of simular(base(), itens, JANELA)) {
      expect(Math.round((m.sobraReal - m.impacto) * 100) / 100).toBe(m.sobraSimulada);
      const detalhe = m.itens.reduce((s, i) => s + i.valor, 0);
      expect(Math.round(detalhe * 100) / 100).toBe(m.impacto);
    }
  });

  it("marca o mês negativo", () => {
    // Sobra real é 3000 por mês.
    const [out] = simular(base(), [item({ data: "2026-10-01", valor: 3500 })], JANELA);
    expect(out.sobraSimulada).toBe(-500);
    expect(out.negativo).toBe(true);
  });

  it("gasto mensal simulado não interfere numa conta fixa real paga no mês", () => {
    // Aluguel pago por 2100 em vez dos 2000 previstos.
    const dados = base({
      lancamentos: [
        { tipo: "conta_fixa", valor: 2100, data_referencia: "2026-10-01", conta_recorrente_id: "aluguel" },
      ],
    });
    const [out] = simular(
      dados,
      [item({ id: "aluguel", tipo: "mensal", data: "2026-10-01", valor: 50 })],
      JANELA,
    );
    expect(out.sobraReal).toBe(2900);
    expect(out.impacto).toBe(50);
  });
});

describe("cartão fora da conta", () => {
  const noCartaoInativo = item({
    tipo: "parcelada",
    data: "2026-10-01",
    cartao_id: "desativado",
    parcelas: 2,
    valor: 400,
  });

  it("é sinalizado e não mexe na sobra", () => {
    expect(itensForaDaConta(base(), [noCartaoInativo]).get("i1")).toBe(
      "cartao_inativo",
    );
    const meses = simular(base(), [noCartaoInativo], JANELA);
    expect(meses.every((m) => m.impacto === 0 && m.itens.length === 0)).toBe(true);
  });
});

describe("aplicarItens", () => {
  it("não altera os dados de entrada", () => {
    const dados = base();
    const copia = structuredClone(dados);
    aplicarItens(dados, [
      item({}),
      item({ id: "p", tipo: "parcelada", cartao_id: "nubank", parcelas: 2, data: "2026-10-05" }),
      item({ id: "m", tipo: "mensal" }),
    ]);
    expect(dados).toEqual(copia);
  });
});

describe("resumir", () => {
  it("conta meses negativos e acha o pior", () => {
    const meses = simular(
      base(),
      [item({ data: "2026-10-01", valor: 3500 }), item({ id: "x", data: "2027-02-01", valor: 4000 })],
      JANELA,
    );
    const r = resumir(meses);
    expect(r.mesesNegativos).toBe(2);
    expect(r.piorMes?.mes.chave).toBe("2027-02");
    expect(r.piorMes?.sobraSimulada).toBe(-1000);
  });
});

describe("ultimoMesDoItem", () => {
  it("parcelada termina na última parcela; mensal sem fim não termina", () => {
    expect(
      ultimoMesDoItem(
        item({ tipo: "parcelada", data: "2026-10-20", parcelas: 18 }),
        NUBANK,
      )?.chave,
    ).toBe("2028-04");
    expect(ultimoMesDoItem(item({ tipo: "mensal" }), undefined)).toBeNull();
  });
});

describe("itensAntesDoInicio", () => {
  it("compara pelo mês, inclusive pra data de compra no meio do mês", () => {
    const itens = [
      { descricao: "Antes", data: "2026-09-30" },
      { descricao: "No mês", data: "2026-10-25" },
    ];
    expect(itensAntesDoInicio(itens, "2026-10-01")).toEqual(["Antes"]);
  });
});
