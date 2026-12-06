import { describe, expect, it } from "vitest";
import { buildMes } from "@/lib/mes";
import { mesDaParcela, mesPrimeiraParcela, type CartaoFatura } from "@/lib/cartao-calc";
import {
  conferir,
  dataDaCompra,
  lerFatura,
  limparDescricao,
  similaridade,
  sugerirClassificacao,
  valorTotalDaLinha,
  type ItemEsperado,
  type LinhaFatura,
} from "./conferencia-fatura";

function linha(p: Partial<LinhaFatura> & { linha: number }): LinhaFatura {
  return {
    data: null,
    descricao: "LOJA",
    valor: 10,
    parcela: null,
    totalParcelas: null,
    ...p,
  };
}

function item(p: Partial<ItemEsperado> & { id: string }): ItemEsperado {
  return {
    tipo: "compra",
    descricao: "Loja",
    valor: 10,
    parcela: null,
    totalParcelas: null,
    data: null,
    ...p,
  };
}

describe("lerFatura", () => {
  it("lê com e sem cabeçalho, separador ponto e vírgula", () => {
    const com = lerFatura("data;descricao;valor;parcela\n2026-11-03;NETSHOES;89,90;3/10");
    const sem = lerFatura("2026-11-03;NETSHOES;89,90;3/10");
    for (const r of [com, sem]) {
      expect(r.erros).toEqual([]);
      expect(r.linhas).toHaveLength(1);
      expect(r.linhas[0]).toMatchObject({
        data: "2026-11-03",
        descricao: "NETSHOES",
        valor: 89.9,
        parcela: 3,
        totalParcelas: 10,
      });
    }
  });

  it("aceita TAB como separador (colado de planilha)", () => {
    const r = lerFatura("03/11/2026\tIFOOD\t42,50\t");
    expect(r.erros).toEqual([]);
    expect(r.linhas[0]).toMatchObject({
      data: "2026-11-03",
      descricao: "IFOOD",
      valor: 42.5,
      parcela: null,
      totalParcelas: null,
    });
  });

  it("entende os formatos de valor 89,90, 1.234,56 e R$ 10,00", () => {
    const r = lerFatura(
      ["2026-11-01;A;89,90;", "2026-11-02;B;1.234,56;", "2026-11-03;C;R$ 10,00;"].join("\n"),
    );
    expect(r.erros).toEqual([]);
    expect(r.linhas.map((l) => l.valor)).toEqual([89.9, 1234.56, 10]);
  });

  it("aceita data DD/MM/AAAA e AAAA-MM-DD", () => {
    const r = lerFatura("05/12/2026;A;1,00;\n2026-12-05;B;1,00;");
    expect(r.linhas.map((l) => l.data)).toEqual(["2026-12-05", "2026-12-05"]);
  });

  it("linha inválida vira erro com o número da linha e não derruba as outras", () => {
    const r = lerFatura(
      [
        "data;descricao;valor;parcela",
        "2026-11-40;DATA RUIM;10,00;",
        "2026-11-03;OK;10,00;",
        "2026-11-03;VALOR RUIM;abc;",
        "2026-11-03;PARCELA RUIM;10,00;11/10",
        "só uma coluna",
      ].join("\n"),
    );
    expect(r.linhas.map((l) => l.descricao)).toEqual(["OK"]);
    expect(r.erros.map((e) => e.linha)).toEqual([2, 4, 5, 6]);
  });

  it("estornos negativos e pagamento da fatura contam como ignorados", () => {
    const r = lerFatura(
      [
        "2026-11-03;ESTORNO LOJA;-25,00;",
        "2026-11-04;PAGAMENTO RECEBIDO;1.500,00;",
        "2026-11-05;MERCADO;30,00;",
      ].join("\n"),
    );
    expect(r.ignoradas).toBe(2);
    expect(r.linhas.map((l) => l.descricao)).toEqual(["MERCADO"]);
  });

  it("parcela 1/1 vira compra à vista", () => {
    const r = lerFatura("2026-11-03;LOJA;10,00;1/1");
    expect(r.linhas[0]).toMatchObject({ parcela: null, totalParcelas: null });
  });

  it("ignora a cerca de bloco de código que o claude.ai devolve", () => {
    const r = lerFatura("```csv\ndata;descricao;valor;parcela\n2026-11-03;LOJA;10,00;\n```");
    expect(r.erros).toEqual([]);
    expect(r.linhas).toHaveLength(1);
  });
});

describe("similaridade e limparDescricao", () => {
  it("prefixo de adquirente não atrapalha: PAG*NETSHOES ≈ Netshoes tênis", () => {
    expect(similaridade("PAG*NETSHOES", "Netshoes tênis")).toBeGreaterThanOrEqual(0.9);
  });

  it("lojas diferentes têm similaridade baixa", () => {
    expect(similaridade("IFOOD *RESTAURANTE", "Posto Shell")).toBeLessThan(0.5);
  });

  it("limpa prefixo e parcela e ajusta a caixa", () => {
    expect(limparDescricao("PAG*NETSHOES PARC 03/10")).toBe("Netshoes");
  });
});

describe("conferir", () => {
  it("bate por valor e parcela", () => {
    const r = conferir(
      [linha({ linha: 1, descricao: "NETSHOES", valor: 89.9, parcela: 3, totalParcelas: 10 })],
      [item({ id: "a", descricao: "Tênis corrida", valor: 89.9, parcela: 3, totalParcelas: 10 })],
    );
    expect(r.bateu).toHaveLength(1);
    expect(r.bateu[0].item.id).toBe("a");
    expect(r.talvez).toEqual([]);
    expect(r.naoEncontradas).toEqual([]);
  });

  it("desempata duas compras de mesmo valor pela descrição", () => {
    const r = conferir(
      [linha({ linha: 1, descricao: "PAG*NETSHOES", valor: 50 })],
      [
        item({ id: "mercado", descricao: "Mercado", valor: 50 }),
        item({ id: "netshoes", descricao: "Netshoes tênis", valor: 50 }),
      ],
    );
    expect(r.bateu.map((p) => p.item.id)).toEqual(["netshoes"]);
    expect(r.semCorrespondencia.map((i) => i.id)).toEqual(["mercado"]);
  });

  it("mesmo valor com parcela diferente vai para talvez", () => {
    const r = conferir(
      [linha({ linha: 1, valor: 89.9, parcela: 3, totalParcelas: 10 })],
      [item({ id: "a", valor: 89.9, parcela: 2, totalParcelas: 10 })],
    );
    expect(r.bateu).toEqual([]);
    expect(r.talvez.map((p) => p.item.id)).toEqual(["a"]);
  });

  it("valor próximo com descrição parecida vai para talvez", () => {
    const r = conferir(
      [linha({ linha: 1, descricao: "NETSHOES", valor: 90 })],
      [item({ id: "a", descricao: "Netshoes", valor: 89.9 })],
    );
    expect(r.bateu).toEqual([]);
    expect(r.talvez.map((p) => p.item.id)).toEqual(["a"]);
  });

  it("linha sem candidato vai para não encontradas", () => {
    const r = conferir(
      [linha({ linha: 1, descricao: "IFOOD", valor: 42.5 })],
      [item({ id: "a", descricao: "Posto Shell", valor: 200 })],
    );
    expect(r.naoEncontradas.map((l) => l.linha)).toEqual([1]);
    expect(r.semCorrespondencia.map((i) => i.id)).toEqual(["a"]);
  });

  it("assinatura casa com linha à vista", () => {
    const r = conferir(
      [linha({ linha: 1, descricao: "NETFLIX.COM", valor: 55.9 })],
      [item({ id: "netflix", tipo: "assinatura", descricao: "Netflix", valor: 55.9 })],
    );
    expect(r.bateu.map((p) => p.item.tipo)).toEqual(["assinatura"]);
  });

  it("cada item é usado uma vez só", () => {
    const r = conferir(
      [
        linha({ linha: 1, descricao: "IFOOD", valor: 42.5 }),
        linha({ linha: 2, descricao: "IFOOD", valor: 42.5 }),
      ],
      [item({ id: "a", descricao: "iFood", valor: 42.5 })],
    );
    expect(r.bateu).toHaveLength(1);
    expect(r.naoEncontradas).toHaveLength(1);
    expect(r.semCorrespondencia).toEqual([]);
  });

  it("lista os itens do app que não vieram na fatura", () => {
    const r = conferir(
      [linha({ linha: 1, valor: 10 })],
      [item({ id: "a", valor: 10 }), item({ id: "b", descricao: "Outra coisa", valor: 999 })],
    );
    expect(r.semCorrespondencia.map((i) => i.id)).toEqual(["b"]);
  });
});

describe("dataDaCompra", () => {
  function caiNaFatura(iso: string, cartao: CartaoFatura, numero: number) {
    return mesDaParcela(mesPrimeiraParcela(iso, cartao), numero - 1).chave;
  }

  const fecha10vence17: CartaoFatura = { dia_fechamento: 10, dia_vencimento: 17 };
  const fecha25vence5: CartaoFatura = { dia_fechamento: 25, dia_vencimento: 5 };

  it("mantém a data da linha quando ela já é coerente", () => {
    const mes = buildMes(2026, 12);
    const data = dataDaCompra({ data: "2026-10-05", parcela: 3 }, fecha10vence17, mes);
    expect(data).toBe("2026-10-05");
  });

  it("recua a data quando o banco manda a data da parcela (fecha 10, vence 17)", () => {
    const mes = buildMes(2026, 12);
    const data = dataDaCompra({ data: "2026-12-05", parcela: 3 }, fecha10vence17, mes);
    expect(caiNaFatura(data, fecha10vence17, 3)).toBe("2026-12");
    expect(data.slice(8)).toBe("05");
  });

  it("vira o ano: parcela 3/10 na fatura de jan/2027 (fecha 25, vence 5)", () => {
    const mes = buildMes(2027, 1);
    for (const linhaData of ["2026-10-20", "2027-01-10", null]) {
      const data = dataDaCompra({ data: linhaData, parcela: 3 }, fecha25vence5, mes);
      expect(caiNaFatura(data, fecha25vence5, 3)).toBe("2027-01");
    }
    expect(dataDaCompra({ data: "2026-10-20", parcela: 3 }, fecha25vence5, mes)).toBe(
      "2026-10-20",
    );
  });

  it("compra à vista cai na própria fatura", () => {
    const mes = buildMes(2026, 12);
    for (const cartao of [fecha10vence17, fecha25vence5]) {
      const data = dataDaCompra({ data: "2026-12-01", parcela: null }, cartao, mes);
      expect(caiNaFatura(data, cartao, 1)).toBe("2026-12");
    }
  });
});

describe("valorTotalDaLinha", () => {
  it("multiplica a parcela pelo total de parcelas", () => {
    expect(valorTotalDaLinha({ valor: 89.9, totalParcelas: 10 })).toBe(899);
    expect(valorTotalDaLinha({ valor: 33.33, totalParcelas: 3 })).toBe(99.99);
  });

  it("à vista é o próprio valor", () => {
    expect(valorTotalDaLinha({ valor: 42.5, totalParcelas: null })).toBe(42.5);
  });
});

describe("sugerirClassificacao", () => {
  const historico = [
    { descricao: "Padaria Pão Quente", categoria_id: "padaria", quem_gastou: "bruno" },
    { descricao: "Netshoes", categoria_id: "roupas", quem_gastou: "casal" },
  ];

  it("pega a compra mais parecida", () => {
    expect(sugerirClassificacao("PAG*NETSHOES", historico)).toEqual({
      categoria_id: "roupas",
      quem_gastou: "casal",
    });
  });

  it("sem nada parecido (abaixo de 0.6), não chuta", () => {
    expect(sugerirClassificacao("Posto Shell", historico)).toEqual({
      categoria_id: null,
      quem_gastou: null,
    });
  });
});
