/**
 * Conferência de fatura: compara as linhas de uma fatura (vindas do banco,
 * normalmente extraídas pelo claude.ai) com o que o app espera para aquela
 * fatura, e aponta o que falta cadastrar.
 *
 * Tudo aqui é puro — sem banco, sem DOM — para rodar no navegador e ser
 * testado no Vitest. Quem busca os dados é a página `/cartoes/[id]/conferir`;
 * quem grava é `cadastrarComprasConferidas`.
 */

import { parseBRLInput } from "@/lib/format";
import { buildMes, type MesRef } from "@/lib/mes";
import {
  mesDaParcela,
  mesPrimeiraParcela,
  type CartaoFatura,
  type faturaDoMes,
} from "@/lib/cartao-calc";

// ------------------------------------------------------------------
// Leitura do texto colado
// ------------------------------------------------------------------

/** Uma linha da fatura do banco, já lida. `valor` é o valor daquela linha (a parcela). */
export type LinhaFatura = {
  linha: number; // número da linha no texto colado, para mensagens de erro
  data: string | null; // YYYY-MM-DD
  descricao: string;
  valor: number;
  parcela: number | null; // 3 em "3/10"; null = à vista
  totalParcelas: number | null; // 10 em "3/10"; null = à vista
};

export type ErroDeLinha = { linha: number; mensagem: string };

export type LeituraFatura = {
  linhas: LinhaFatura[];
  erros: ErroDeLinha[];
  /** Estornos, créditos e o pagamento da fatura anterior — não são compras. */
  ignoradas: number;
};

/** Cabeçalho que a tela pede para o claude.ai devolver. */
export const CABECALHO_FATURA = "data;descricao;valor;parcela";

const PAGAMENTO = /\b(PAGAMENTO|PAGTO|PGTO)\b.*\b(FATURA|RECEBIDO|EFETUADO)\b|\bPAGAMENTO RECEBIDO\b|\bPAGAMENTO DE FATURA\b/;

function lerData(bruto: string): string | null | "invalida" {
  const v = bruto.trim();
  if (!v) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  let ano: number, mes: number, dia: number;
  if (m) {
    [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else {
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(v);
    if (!m) return "invalida";
    dia = Number(m[1]);
    mes = Number(m[2]);
    ano = Number(m[3].length === 2 ? `20${m[3]}` : m[3]);
  }
  if (mes < 1 || mes > 12) return "invalida";
  const ultimo = new Date(ano, mes, 0).getDate();
  if (dia < 1 || dia > ultimo) return "invalida";
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/**
 * Lê o texto no formato `data;descricao;valor;parcela`. Também aceita TAB
 * como separador (colar de planilha). O cabeçalho é opcional.
 *
 * Nunca lança: linha ruim vira item em `erros` e o resto segue.
 */
export function lerFatura(texto: string): LeituraFatura {
  const linhas: LinhaFatura[] = [];
  const erros: ErroDeLinha[] = [];
  let ignoradas = 0;

  const brutas = texto.replace(/^﻿/, "").split(/\r?\n/);
  brutas.forEach((crua, i) => {
    const n = i + 1;
    const linha = crua.trim();
    if (!linha) return;
    // Cerca de bloco de código, caso o claude.ai devolva entre ```.
    if (linha.startsWith("```")) return;

    const sep = linha.includes(";") ? ";" : "\t";
    const partes = linha.split(sep).map((p) => p.trim().replace(/^"(.*)"$/, "$1"));

    if (/^data$/i.test(partes[0] ?? "")) return; // cabeçalho

    if (partes.length < 3) {
      erros.push({ linha: n, mensagem: "esperava data;descricao;valor;parcela" });
      return;
    }
    const [dataBruta, descricao, valorBruto, parcelaBruta = ""] = partes;

    const data = lerData(dataBruta);
    if (data === "invalida") {
      erros.push({ linha: n, mensagem: `data inválida ("${dataBruta}")` });
      return;
    }
    if (!descricao) {
      erros.push({ linha: n, mensagem: "descrição vazia" });
      return;
    }

    const negativo = /^-|^\(.*\)$|-$/.test(valorBruto.replace(/\s/g, ""));
    const valor = parseBRLInput(valorBruto.replace(/[-()]/g, ""));
    if (valor === null) {
      erros.push({ linha: n, mensagem: `valor inválido ("${valorBruto}")` });
      return;
    }
    if (negativo || valor === 0 || PAGAMENTO.test(normalizar(descricao))) {
      ignoradas++;
      return;
    }

    let parcela: number | null = null;
    let totalParcelas: number | null = null;
    if (parcelaBruta) {
      const p = /^(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})$/i.exec(parcelaBruta);
      if (!p) {
        erros.push({ linha: n, mensagem: `parcela inválida ("${parcelaBruta}")` });
        return;
      }
      parcela = Number(p[1]);
      totalParcelas = Number(p[2]);
      if (parcela < 1 || totalParcelas > 60 || parcela > totalParcelas) {
        erros.push({ linha: n, mensagem: `parcela inválida ("${parcelaBruta}")` });
        return;
      }
      if (totalParcelas === 1) {
        parcela = null;
        totalParcelas = null;
      }
    }

    linhas.push({ linha: n, data, descricao, valor, parcela, totalParcelas });
  });

  return { linhas, erros, ignoradas };
}

// ------------------------------------------------------------------
// Descrições
// ------------------------------------------------------------------

/** Maiúsculas, sem acento, sem pontuação. */
export function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9*]+/g, " ")
    .trim();
}

// Prefixos de adquirente/intermediador: "PAG*LOJA", "MP *LOJA", "IFD*BAR".
const PREFIXO = /^[A-Z0-9]{1,6}\s?\*\s?/;
const PARCELA_NA_DESCRICAO = /\b(PARC(ELA)?\s*)?\d{1,2}\s*(\/|DE)\s*\d{1,2}\b/g;
const VAZIAS = new Set(["DE", "DA", "DO", "DAS", "DOS", "COM", "LTDA", "EIRELI", "SA", "ME", "BR", "PARC", "PARCELA"]);

function palavras(s: string): string[] {
  return normalizar(s)
    .replace(PREFIXO, "")
    .replace(PARCELA_NA_DESCRICAO, " ")
    .replace(/\*/g, " ")
    .split(/\s+/)
    .filter((p) => p.length >= 3 && !/^\d+$/.test(p) && !VAZIAS.has(p));
}

/**
 * Quanto duas descrições parecem a mesma loja, de 0 a 1: fração das palavras
 * da descrição menor que aparecem na outra. Uma palavra "aparece" se for igual
 * ou se uma começa com a outra (≥4 letras) — o banco corta nomes longos.
 */
export function similaridade(a: string, b: string): number {
  const pa = [...new Set(palavras(a))];
  const pb = [...new Set(palavras(b))];
  if (pa.length === 0 || pb.length === 0) return 0;
  const [menor, maior] = pa.length <= pb.length ? [pa, pb] : [pb, pa];
  const bate = (x: string, y: string) =>
    x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)));
  const comuns = menor.filter((x) => maior.some((y) => bate(x, y))).length;
  return comuns / menor.length;
}

/** "PAG*NETSHOES PARC 03/10" → "Netshoes". Ponto de partida para o usuário editar. */
export function limparDescricao(s: string): string {
  const limpa = s
    .trim()
    .replace(/^[A-Za-z0-9]{1,6}\s?\*\s?/, "")
    .replace(/\b(parc(ela)?\s*)?\d{1,2}\s*(\/|de)\s*\d{1,2}\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!limpa) return s.trim();
  // Só reescreve a caixa quando veio tudo em maiúsculas, como os bancos mandam.
  if (limpa !== limpa.toUpperCase()) return limpa;
  return limpa
    .toLowerCase()
    .replace(/(^|\s)(\p{L})/gu, (_, esp: string, l: string) => esp + l.toUpperCase());
}

// ------------------------------------------------------------------
// Comparação
// ------------------------------------------------------------------

/** O que o app já tem naquela fatura: uma parcela de compra ou uma assinatura. */
export type ItemEsperado = {
  id: string;
  tipo: "compra" | "assinatura";
  descricao: string;
  valor: number; // valor que cai nesta fatura
  parcela: number | null; // null = à vista ou assinatura
  totalParcelas: number | null;
  data: string | null; // data da compra; null para assinatura
};

/** Converte o resultado de `faturaDoMes` na lista de esperados. */
export function itensEsperados(
  fatura: ReturnType<typeof faturaDoMes>,
): ItemEsperado[] {
  return [
    ...fatura.parcelas.map(
      (p): ItemEsperado => ({
        id: p.compra.id,
        tipo: "compra",
        descricao: p.compra.descricao,
        valor: p.valor,
        parcela: p.total > 1 ? p.numero : null,
        totalParcelas: p.total > 1 ? p.total : null,
        data: p.compra.data_compra,
      }),
    ),
    ...fatura.assinaturas.map(
      (a): ItemEsperado => ({
        id: a.assinatura.id,
        tipo: "assinatura",
        descricao: a.assinatura.descricao,
        valor: a.valor,
        parcela: null,
        totalParcelas: null,
        data: null,
      }),
    ),
  ];
}

export type Par = { linha: LinhaFatura; item: ItemEsperado; motivo: string };

export type ResultadoConferencia = {
  bateu: Par[];
  talvez: Par[];
  naoEncontradas: LinhaFatura[];
  /** Estão no app mas não vieram na fatura colada. Só informativo. */
  semCorrespondencia: ItemEsperado[];
};

const TOLERANCIA = 0.02;

function diasEntre(a: string, b: string): number {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
}

function mesmaParcela(l: LinhaFatura, i: ItemEsperado): boolean {
  return l.parcela === i.parcela && l.totalParcelas === i.totalParcelas;
}

/**
 * Pontua um par linha × item. Acima de 100 = "bateu"; entre 1 e 99 = "talvez";
 * 0 = não tem relação.
 */
function pontuar(l: LinhaFatura, i: ItemEsperado): { pontos: number; motivo: string } {
  const valorIgual = Math.abs(l.valor - i.valor) <= TOLERANCIA;
  const sim = similaridade(l.descricao, i.descricao);
  const dataPerto =
    l.parcela === null && l.data !== null && i.data !== null && diasEntre(l.data, i.data) <= 3;

  if (valorIgual && mesmaParcela(l, i)) {
    return { pontos: 100 + sim * 10 + (dataPerto ? 5 : 0), motivo: "mesmo valor e parcela" };
  }
  if (valorIgual) {
    return { pontos: 50 + sim * 10 + (dataPerto ? 5 : 0), motivo: "mesmo valor, parcela diferente" };
  }
  // Valor diferente só vira suspeita se a loja parece a mesma e o valor é próximo.
  const perto = Math.abs(l.valor - i.valor) <= Math.max(1, i.valor * 0.2);
  if (sim >= 0.5 && perto && (l.parcela === null || mesmaParcela(l, i))) {
    return { pontos: 20 + sim * 10 + (dataPerto ? 5 : 0), motivo: "descrição parecida, valor diferente" };
  }
  return { pontos: 0, motivo: "" };
}

/**
 * Casa as linhas da fatura com os itens do app, cada um no máximo uma vez.
 *
 * Guloso pela pontuação: primeiro todos os pares que batem (valor + parcela),
 * desempatados pela descrição e pela data; depois os suspeitos. Na dúvida a
 * linha cai em "talvez", nunca some.
 */
export function conferir(
  linhas: LinhaFatura[],
  esperados: ItemEsperado[],
): ResultadoConferencia {
  const pares: { l: LinhaFatura; i: ItemEsperado; pontos: number; motivo: string }[] = [];
  for (const l of linhas) {
    for (const i of esperados) {
      const { pontos, motivo } = pontuar(l, i);
      if (pontos > 0) pares.push({ l, i, pontos, motivo });
    }
  }
  pares.sort((a, b) => b.pontos - a.pontos || a.l.linha - b.l.linha);

  const linhasUsadas = new Set<number>();
  const itensUsados = new Set<string>();
  const bateu: Par[] = [];
  const talvez: Par[] = [];

  for (const p of pares) {
    const chaveItem = `${p.i.tipo}:${p.i.id}`;
    if (linhasUsadas.has(p.l.linha) || itensUsados.has(chaveItem)) continue;
    linhasUsadas.add(p.l.linha);
    itensUsados.add(chaveItem);
    (p.pontos >= 100 ? bateu : talvez).push({ linha: p.l, item: p.i, motivo: p.motivo });
  }

  const porLinha = (a: Par, b: Par) => a.linha.linha - b.linha.linha;
  return {
    bateu: bateu.sort(porLinha),
    talvez: talvez.sort(porLinha),
    naoEncontradas: linhas.filter((l) => !linhasUsadas.has(l.linha)),
    semCorrespondencia: esperados.filter((i) => !itensUsados.has(`${i.tipo}:${i.id}`)),
  };
}

// ------------------------------------------------------------------
// Montagem da compra a cadastrar
// ------------------------------------------------------------------

function somarMeses(m: MesRef, delta: number): MesRef {
  const total = m.ano * 12 + (m.mes - 1) + delta;
  return buildMes(Math.floor(total / 12), (total % 12) + 1);
}

function dataNoMes(m: MesRef, dia: number): string {
  const ultimo = Number(m.ultimoDia.slice(8));
  return `${m.chave}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}

/**
 * Data de compra que faz a parcela `numero` cair exatamente na fatura
 * `mesFatura` deste cartão.
 *
 * Usa a data da linha quando ela já é coerente. Senão mantém o dia e procura
 * o mês certo — a fatura costuma trazer a data original da compra, mas tem
 * banco que manda a data do lançamento da parcela.
 */
export function dataDaCompra(
  linha: Pick<LinhaFatura, "data" | "parcela">,
  cartao: CartaoFatura,
  mesFatura: MesRef,
): string {
  const numero = linha.parcela ?? 1;
  const alvoPrimeira = somarMeses(mesFatura, -(numero - 1));
  const confere = (iso: string) => {
    const p = mesPrimeiraParcela(iso, cartao);
    return p.chave === alvoPrimeira.chave && mesDaParcela(p, numero - 1).chave === mesFatura.chave;
  };

  if (linha.data && confere(linha.data)) return linha.data;

  const dias = [
    linha.data ? Number(linha.data.slice(8)) : null,
    cartao.dia_fechamento,
    1,
  ].filter((d): d is number => d !== null);

  for (const dia of dias) {
    // A compra fecha no máximo ~2 meses antes do vencimento da 1ª parcela.
    for (let recuo = 0; recuo <= 3; recuo++) {
      const candidata = dataNoMes(somarMeses(alvoPrimeira, -recuo), dia);
      if (confere(candidata)) return candidata;
    }
  }
  // Inalcançável com dias 1..31 válidos; mantém um valor seguro.
  return dataNoMes(somarMeses(alvoPrimeira, -1), 1);
}

/**
 * O que a tela manda para `cadastrarComprasConferidas` por compra marcada.
 * `quem_gastou`: uuid do profile, `QUEM_CASAL` ou null.
 */
export type ItemConferido = {
  descricao: string;
  valor_total: number;
  data_compra: string; // YYYY-MM-DD
  parcelas: number;
  categoria_id: string | null;
  quem_gastou: string | null;
};

/** Valor total de uma compra a partir do valor da parcela. */
export function valorTotalDaLinha(linha: Pick<LinhaFatura, "valor" | "totalParcelas">): number {
  return Math.round(linha.valor * (linha.totalParcelas ?? 1) * 100) / 100;
}

// ------------------------------------------------------------------
// Palpite de classificação
// ------------------------------------------------------------------

export type CompraDoHistorico = {
  descricao: string;
  categoria_id: string | null;
  quem_gastou: string | null;
};

/**
 * Categoria e "quem gastou" da compra mais parecida já cadastrada. O
 * histórico deve vir do mais recente para o mais antigo: no empate, vale o
 * hábito atual.
 */
export function sugerirClassificacao(
  descricao: string,
  historico: CompraDoHistorico[],
): { categoria_id: string | null; quem_gastou: string | null } {
  let melhor: CompraDoHistorico | null = null;
  let melhorSim = 0.6; // abaixo disso, palpite é chute
  for (const h of historico) {
    const s = similaridade(descricao, h.descricao);
    if (s > melhorSim) {
      melhor = h;
      melhorSim = s;
      if (s === 1) break;
    }
  }
  return {
    categoria_id: melhor?.categoria_id ?? null,
    quem_gastou: melhor?.quem_gastou ?? null,
  };
}

/** Texto que o usuário cola no claude.ai para receber a fatura no formato certo. */
export function promptParaClaude(cartao: string, mes: MesRef): string {
  return [
    `Pegue as transações da fatura do cartão ${cartao} com vencimento em ${mes.label} e me devolva SOMENTE as linhas abaixo, dentro de um bloco de código, sem comentários:`,
    "",
    CABECALHO_FATURA,
    "",
    "Regras:",
    "- data: data da compra, no formato AAAA-MM-DD",
    "- descricao: como aparece na fatura",
    "- valor: o valor cobrado NESTA fatura (para parcelado, o valor da parcela), com vírgula decimal, sem R$",
    "- parcela: \"3/10\" para parcelado; vazio para compra à vista",
    "- estornos e créditos com valor negativo (ex.: -25,00)",
    "- não inclua o pagamento da fatura anterior",
    "- juros, IOF e anuidade cobrados nesta fatura entram como linhas à vista",
    "- inclua as compras de todos os cartões adicionais desta fatura",
    "- uma transação por linha, separando os campos com ponto e vírgula",
  ].join("\n");
}
