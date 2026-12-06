import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { parseMesParam } from "@/lib/mes";
import {
  faturaDoMes,
  type AssinaturaCartaoInfo,
  type CompraCartaoInfo,
} from "@/lib/cartao-calc";
import {
  itensEsperados,
  type CompraDoHistorico,
} from "@/lib/conferencia-fatura";
import { getCategorias } from "@/lib/categorias-server";
import { getMembrosCasal } from "@/lib/membros-server";
import { MonthSwitcher } from "../../../month-switcher";
import { ConferirCliente } from "./conferir-client";

export const metadata: Metadata = { title: "Conferir fatura" };

/**
 * Conferência da fatura: o usuário cola as linhas da fatura do banco e a tela
 * aponta o que ainda não foi cadastrado. A comparação roda no navegador
 * (`conferencia-fatura.ts`); aqui só se busca o que o app espera.
 */
export default async function ConferirFaturaPage({
  params,
  searchParams,
}: PageProps<"/cartoes/[id]/conferir">) {
  const supabase = await createClient();

  const { id } = await params;
  const sp = await searchParams;
  const mes = parseMesParam(typeof sp.mes === "string" ? sp.mes : undefined);

  const [sessao, cartaoRes] = await Promise.all([
    requireSession(),
    supabase
      .from("cartoes")
      .select("id, banco_id, apelido, dia_fechamento, dia_vencimento")
      .eq("id", id)
      .maybeSingle(),
  ]);
  const cartao = cartaoRes.data;
  if (!cartao) notFound();

  const [bancoRes, comprasRes, assinRes, historicoRes, categorias, membros] =
    await Promise.all([
      supabase
        .from("bancos")
        .select("nome")
        .eq("id", cartao.banco_id)
        .maybeSingle(),
      supabase
        .from("compras_cartao")
        .select(
          "id, cartao_id, descricao, valor_total, data_compra, parcelas, parcelas_ja_pagas, categoria",
        )
        .eq("cartao_id", id),
      supabase
        .from("assinaturas_cartao")
        .select(
          "id, cartao_id, descricao, valor_mensal, categoria, inicio_vigencia, fim_vigencia, ativa",
        )
        .eq("cartao_id", id),
      // Histórico do casal inteiro (todos os cartões) para o palpite de
      // categoria e "quem gastou": a mesma loja aparece em cartões diferentes.
      supabase
        .from("compras_cartao")
        .select("descricao, categoria_id, quem_gastou")
        .order("data_compra", { ascending: false })
        .limit(500),
      getCategorias(),
      getMembrosCasal(),
    ]);

  const banco = bancoRes.data;
  const label = banco?.nome
    ? cartao.apelido
      ? `${banco.nome} · ${cartao.apelido}`
      : banco.nome
    : (cartao.apelido ?? "Cartão");

  const fatura = faturaDoMes(
    {
      id: cartao.id,
      dia_fechamento: cartao.dia_fechamento,
      dia_vencimento: cartao.dia_vencimento,
    },
    (comprasRes.data ?? []) as CompraCartaoInfo[],
    mes,
    (assinRes.data ?? []) as AssinaturaCartaoInfo[],
  );

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:p-8">
      <div>
        <Button
          variant="ghost"
          size="sm"
          nativeButton={false}
          render={
            <Link href={`/cartoes/${cartao.id}?mes=${mes.chave}`}>
              <ArrowLeftIcon className="size-4" strokeWidth={2.75} />
              Voltar
            </Link>
          }
        />
      </div>

      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-widest text-primary">
            Conferir fatura
          </p>
          <h2 className="font-heading text-3xl leading-tight md:text-4xl">
            {label}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Fatura de {mes.label} · fecha dia {cartao.dia_fechamento} · vence
            dia {cartao.dia_vencimento}
          </p>
        </div>
        <MonthSwitcher mes={mes} />
      </header>

      <ConferirCliente
        // Trocar de mês recomeça a conferência do zero.
        key={mes.chave}
        cartaoId={cartao.id}
        label={label}
        mes={mes}
        cartao={{
          dia_fechamento: cartao.dia_fechamento,
          dia_vencimento: cartao.dia_vencimento,
        }}
        esperados={itensEsperados(fatura)}
        historico={(historicoRes.data ?? []) as CompraDoHistorico[]}
        categorias={categorias}
        membros={membros}
        userId={sessao.userId}
      />
    </div>
  );
}
