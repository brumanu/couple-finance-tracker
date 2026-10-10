import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
} from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { carregarDadosSaldo } from "@/lib/sobra";
import { getCartoesParaSelecao } from "@/lib/cartoes-selection";
import { formatBRL } from "@/lib/format";
import {
  MESES_DO_PLANEJAMENTO,
  TIPO_ITEM_LABEL,
  itensForaDaConta,
  mesDaData,
  resumir,
  rotuloMesCurto,
  simular,
  ultimoMesDoItem,
  type ItemPlanejamento,
  type MesSimulado,
} from "@/lib/planejamento";
import { valoresParcelas } from "@/lib/cartao-calc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EditarPlanejamento, PlanejamentoDialogs } from "../planejamento-dialogs";
import { PlanejamentoActionsMenu } from "../planejamento-actions-menu";
import { EditarItem, ItemDialogs, NovoItem } from "./item-dialogs";
import { ItemActionsMenu } from "./item-actions-menu";
import type { CartaoDoPlanejamento } from "./item-form-dialog";

export const metadata: Metadata = { title: "Planejamento" };

type CartaoRow = {
  id: string;
  apelido: string | null;
  ativo: boolean;
  dia_fechamento: number;
  dia_vencimento: number;
  bancos: { nome: string } | null;
};

function nomeDoCartao(c: CartaoRow | undefined): string {
  if (!c) return "cartão excluído";
  const banco = c.bancos?.nome;
  return banco ? (c.apelido ? `${banco} · ${c.apelido}` : banco) : (c.apelido ?? "Cartão");
}

export default async function PlanejamentoDetailPage({
  params,
}: PageProps<"/planejamento/[id]">) {
  const supabase = await createClient();
  const { id } = await params;

  const [, cenarioRes, itensRes, cartoesRes, opcoesCartao] = await Promise.all([
    requireSession(),
    supabase
      .from("planejamentos")
      .select("id, nome, mes_inicial")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("planejamento_itens")
      .select("id, tipo, descricao, valor, data, cartao_id, parcelas, mes_fim")
      .eq("planejamento_id", id)
      .order("data", { ascending: true })
      .order("created_at", { ascending: true }),
    // Todos os cartões, inclusive desativados: a lista de itens precisa do
    // nome de um cartão que foi desativado depois da simulação.
    supabase
      .from("cartoes")
      .select("id, apelido, ativo, dia_fechamento, dia_vencimento, bancos(nome)"),
    getCartoesParaSelecao(),
  ]);
  const cenario = cenarioRes.data;
  if (!cenario) notFound();

  const inicio = mesDaData(cenario.mes_inicial);
  const itens = (itensRes.data ?? []) as ItemPlanejamento[];
  const cartaoPorId = new Map(
    ((cartoesRes.data ?? []) as unknown as CartaoRow[]).map((c) => [c.id, c]),
  );

  const { meses: janela, dados } = await carregarDadosSaldo(
    inicio,
    MESES_DO_PLANEJAMENTO,
  );
  const meses = simular(dados, itens, janela);
  const resumo = resumir(meses);
  const fora = itensForaDaConta(dados, itens);
  const fimDaJanela = janela[janela.length - 1];

  const cartoesDoForm: CartaoDoPlanejamento[] = opcoesCartao.flatMap((o) => {
    const c = cartaoPorId.get(o.id);
    return c
      ? [{ ...o, dia_fechamento: c.dia_fechamento, dia_vencimento: c.dia_vencimento }]
      : [];
  });

  return (
    <PlanejamentoDialogs>
      <ItemDialogs
        planejamentoId={cenario.id}
        mesInicial={cenario.mes_inicial}
        cartoes={cartoesDoForm}
      >
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:gap-7 md:p-8">
          <div>
            <Button
              variant="ghost"
              size="sm"
              nativeButton={false}
              render={
                <Link href="/planejamento">
                  <ArrowLeftIcon className="size-4" strokeWidth={2.75} />
                  Cenários
                </Link>
              }
            />
          </div>

          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-heading text-3xl leading-tight md:text-[34px]">
                {cenario.nome}
              </h2>
              <p className="mt-1.5 text-[15px] text-neutral-700">
                {rotuloMesCurto(inicio)} → {rotuloMesCurto(fimDaJanela)} ·
                simulação em cima da situação real
              </p>
            </div>
            <div className="flex items-center gap-1">
              <EditarPlanejamento linha={cenario} />
              <PlanejamentoActionsMenu
                id={cenario.id}
                nome={cenario.nome}
                voltarAoExcluir
              />
            </div>
          </header>

          <Veredito itens={itens.length} resumo={resumo} />

          <Grafico meses={meses} />

          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 px-1">
              <h3 className="font-heading text-[20px]">Compras simuladas</h3>
              {itens.length > 0 && <NovoItem />}
            </div>

            {itens.length === 0 ? (
              <Card>
                <div className="flex flex-col items-center gap-3 p-8 text-center">
                  <p className="max-w-[44ch] text-sm text-muted-foreground">
                    Adicione uma compra pra ver o impacto. O gráfico acima já
                    mostra a sobra real de cada mês.
                  </p>
                  <NovoItem />
                </div>
              </Card>
            ) : (
              <div className="flex flex-col gap-2.5">
                {itens.map((item) => {
                  const cartao = item.cartao_id
                    ? cartaoPorId.get(item.cartao_id)
                    : undefined;
                  const ultimo = ultimoMesDoItem(item, cartao);
                  const passaDaJanela =
                    ultimo === null || ultimo.chave > fimDaJanela.chave;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-4 rounded-[26px] bg-card px-5 py-4"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-semibold">
                          {item.descricao}
                        </p>
                        <p className="truncate text-[13px] text-neutral-700">
                          {detalheDoItem(item, nomeDoCartao(cartao))}
                          {passaDaJanela &&
                            (ultimo
                              ? ` · termina em ${rotuloMesCurto(ultimo)}`
                              : " · sem fim")}
                        </p>
                        {fora.get(item.id) === "cartao_inativo" && (
                          <p className="mt-0.5 flex items-center gap-1 text-[12px] font-medium text-destructive">
                            <AlertTriangleIcon className="size-3.5" strokeWidth={2.75} />
                            Não entra na conta: cartão desativado
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-[15px] font-medium tabular-nums">
                        {formatBRL(item.valor)}
                        {item.tipo === "mensal" && (
                          <span className="text-[12px] font-normal text-neutral-600">
                            /mês
                          </span>
                        )}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <EditarItem linha={item} />
                        <ItemActionsMenu
                          planejamentoId={cenario.id}
                          id={item.id}
                          descricao={item.descricao}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="px-1 font-heading text-[20px]">Mês a mês</h3>
            <div className="flex flex-col gap-2">
              {meses.map((m) => (
                <LinhaMes key={m.mes.chave} m={m} />
              ))}
            </div>
          </section>
        </div>
      </ItemDialogs>
    </PlanejamentoDialogs>
  );
}

function detalheDoItem(item: ItemPlanejamento, cartao: string): string {
  switch (item.tipo) {
    case "avista":
      return `${TIPO_ITEM_LABEL.avista} em ${rotuloMesCurto(mesDaData(item.data))}`;
    case "parcelada": {
      const n = item.parcelas ?? 1;
      const [parcela] = valoresParcelas(Number(item.valor), n);
      return `${n}x de ${formatBRL(parcela)} no ${cartao}`;
    }
    case "mensal":
      return `Todo mês desde ${rotuloMesCurto(mesDaData(item.data))}`;
  }
}

function Veredito({
  itens,
  resumo,
}: {
  itens: number;
  resumo: ReturnType<typeof resumir>;
}) {
  const negativos = resumo.mesesNegativos;
  const pior = resumo.piorMes;
  const ok = negativos === 0;
  return (
    <div
      className={`flex items-center gap-4 rounded-[26px] px-5 py-4 ${
        ok ? "bg-card" : "border border-accent-300 bg-accent-100"
      }`}
    >
      <div
        className={`flex size-10 shrink-0 items-center justify-center rounded-full ${
          ok ? "bg-sage-300 text-sage-800" : "bg-primary text-primary-foreground"
        }`}
      >
        {ok ? (
          <CheckCircle2Icon className="size-5" strokeWidth={2.75} />
        ) : (
          <AlertTriangleIcon className="size-5" strokeWidth={2.75} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className={`text-[15px] font-semibold ${ok ? "" : "text-accent-800"}`}>
          {ok
            ? itens === 0
              ? "Todos os 12 meses fecham positivos hoje"
              : "Cabe em todos os 12 meses"
            : `Fica negativo em ${negativos} ${negativos === 1 ? "mês" : "meses"}`}
        </p>
        {pior && (
          <p className={`text-[13px] ${ok ? "text-neutral-700" : "text-accent-800/85"}`}>
            Mês mais apertado: {rotuloMesCurto(pior.mes)}, sobra de{" "}
            {formatBRL(pior.sobraSimulada)}
            {itens > 0 && ` (era ${formatBRL(pior.sobraReal)})`}.
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Por mês, duas barras: a clara é a sobra real, a cheia é com a simulação.
 * Mesmo desenho da "Projeção de sobra" do dashboard — eixo no meio quando
 * algum valor fica negativo.
 */
function Grafico({ meses }: { meses: MesSimulado[] }) {
  const maxAbs = meses.reduce(
    (m, x) => Math.max(m, Math.abs(x.sobraReal), Math.abs(x.sobraSimulada)),
    0,
  );
  const temNegativo = meses.some((m) => m.sobraReal < 0 || m.sobraSimulada < 0);
  const meio = temNegativo ? ALTURA_BARRA / 2 : ALTURA_BARRA;

  return (
    <div className="flex flex-col gap-4 rounded-[26px] bg-card p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-widest text-accent-700">
          Sobra dos próximos 12 meses
        </p>
        <div className="flex items-center gap-3 text-[12px] text-neutral-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-sage-300" aria-hidden />
            Real
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-sage-500" aria-hidden />
            Com a simulação
          </span>
        </div>
      </div>

      <div className="-mx-1 overflow-x-auto pb-1">
        <div className="flex min-w-full items-stretch gap-2 px-1">
          {meses.map((m) => (
            <div
              key={m.mes.chave}
              className="flex min-w-[52px] flex-1 flex-col items-center gap-1.5 py-2"
              title={`${m.mes.label}: real ${formatBRL(m.sobraReal)}, com a simulação ${formatBRL(m.sobraSimulada)}`}
            >
              <span
                className={`text-[10px] font-medium tabular-nums ${
                  m.negativo ? "text-destructive" : ""
                }`}
              >
                {formatBRL(m.sobraSimulada).replace("R$ ", "").replace(",00", "")}
              </span>
              <div className="relative flex w-full gap-0.5">
                {temNegativo && (
                  <div
                    className="absolute inset-x-0 h-px bg-border/70"
                    style={{ top: meio }}
                  />
                )}
                <Barra valor={m.sobraReal} maxAbs={maxAbs} meio={meio} />
                <Barra valor={m.sobraSimulada} maxAbs={maxAbs} meio={meio} simulada />
              </div>
              <span className="text-[10px] uppercase tracking-wide text-neutral-700">
                {rotuloMesCurto(m.mes).replace("/", " ")}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const ALTURA_BARRA = 128; // px

/** `meio` é a altura do eixo zero a partir do topo. */
function Barra({
  valor,
  maxAbs,
  meio,
  simulada = false,
}: {
  valor: number;
  maxAbs: number;
  meio: number;
  simulada?: boolean;
}) {
  const h = maxAbs > 0 ? (Math.abs(valor) / maxAbs) * meio : 0;
  const positivo = valor >= 0;
  const cor = positivo
    ? simulada
      ? "bg-sage-500"
      : "bg-sage-300"
    : simulada
      ? "bg-primary"
      : "bg-primary/40";
  return (
    <div className="relative flex-1" style={{ height: ALTURA_BARRA }}>
      <div
        className={`absolute inset-x-0 ${cor} ${positivo ? "rounded-t-md" : "rounded-b-md"}`}
        style={
          positivo
            ? { bottom: ALTURA_BARRA - meio, height: Math.max(2, h) }
            : { top: meio, height: Math.max(2, h) }
        }
      />
    </div>
  );
}

function LinhaMes({ m }: { m: MesSimulado }) {
  return (
    <details className="group rounded-[22px] bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 [&::-webkit-details-marker]:hidden">
        <span className="w-20 shrink-0 text-[14px] font-semibold">
          {rotuloMesCurto(m.mes)}
        </span>
        <div className="grid min-w-0 flex-1 grid-cols-3 gap-2 text-right text-[13px] tabular-nums">
          <div>
            <p className="text-[10px] uppercase tracking-wide text-neutral-600">Real</p>
            <p>{formatBRL(m.sobraReal)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-neutral-600">Impacto</p>
            <p className={m.impacto > 0 ? "text-neutral-800" : "text-neutral-500"}>
              {m.impacto > 0 ? `−${formatBRL(m.impacto)}` : "—"}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-neutral-600">Com simulação</p>
            <p className={`font-semibold ${m.negativo ? "text-destructive" : ""}`}>
              {formatBRL(m.sobraSimulada)}
            </p>
          </div>
        </div>
        <ChevronDownIcon
          className="size-4 shrink-0 text-neutral-500 transition-transform group-open:rotate-180"
          strokeWidth={2.75}
        />
      </summary>
      <div className="border-t border-border/60 px-5 py-3">
        {m.itens.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            Nenhuma compra simulada pesa neste mês.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {m.itens.map((i) => (
              <li
                key={i.itemId}
                className="flex items-center justify-between gap-3 text-[13px]"
              >
                <span className="min-w-0 truncate">
                  {i.descricao}{" "}
                  <span className="text-neutral-600">· {i.rotulo}</span>
                </span>
                <span className="shrink-0 tabular-nums">{formatBRL(i.valor)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
