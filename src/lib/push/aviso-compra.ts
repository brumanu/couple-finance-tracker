import { formatBRL } from "@/lib/format";
import type { Notificacao } from "./enviar";

/**
 * Aviso de compra: quando um lança uma compra no cartão ou uma despesa
 * avulsa, os aparelhos do outro recebem um push. Desenho em
 * docs/superpowers/specs/2026-09-11-aviso-de-compra-design.md.
 *
 * Aqui só a parte pura (texto e destinatários); o envio mora em
 * `aviso-compra-server.ts`.
 */

export type CompraLancada =
  | { tipo: "cartao"; cartaoId: string; descricao: string; valor: number }
  | { tipo: "despesa"; descricao: string; valor: number }
  // Conferência de fatura cadastra várias compras de uma vez. Um push por
  // compra encheria o celular do outro de avisos repetidos; vai um só, com a
  // quantidade e a soma dos valores totais.
  | { tipo: "lote"; cartaoId: string; quantidade: number; valor: number };

export function montarAvisoDeCompra(
  quemLancou: string,
  compra: CompraLancada,
): Notificacao {
  if (compra.tipo === "lote") {
    const n = compra.quantidade;
    return {
      title: `${quemLancou} lançou ${n} ${n === 1 ? "compra" : "compras"}`,
      body: `Conferência da fatura — ${formatBRL(compra.valor)}`,
      url: `/cartoes/${compra.cartaoId}`,
    };
  }
  return {
    title: `${quemLancou} lançou`,
    body: `${compra.descricao} — ${formatBRL(compra.valor)}`,
    url: compra.tipo === "cartao" ? `/cartoes/${compra.cartaoId}` : "/despesas",
  };
}

/** Quem lançou não recebe o próprio aviso, em nenhum dos aparelhos. */
export function destinatarios<T extends { profile_id: string }>(
  inscricoesDoCasal: T[],
  quemLancouId: string,
): T[] {
  return inscricoesDoCasal.filter((s) => s.profile_id !== quemLancouId);
}
