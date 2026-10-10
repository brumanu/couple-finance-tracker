import type { Metadata } from "next";
import Link from "next/link";
import { CalendarRangeIcon, ChevronRightIcon } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { carregarDadosSaldo } from "@/lib/sobra";
import { formatBRL } from "@/lib/format";
import { mesDaParcela } from "@/lib/cartao-calc";
import {
  MESES_DO_PLANEJAMENTO,
  janelaDeMeses,
  mesDaData,
  resumir,
  rotuloMesCurto,
  simular,
  type ItemPlanejamento,
} from "@/lib/planejamento";
import { Card } from "@/components/ui/card";
import {
  EditarPlanejamento,
  NovoPlanejamento,
  PlanejamentoDialogs,
} from "./planejamento-dialogs";
import { PlanejamentoActionsMenu } from "./planejamento-actions-menu";

export const metadata: Metadata = { title: "Planejamento" };

type CenarioRow = {
  id: string;
  nome: string;
  mes_inicial: string;
  planejamento_itens: ItemPlanejamento[];
};

export default async function PlanejamentoPage() {
  const supabase = await createClient();

  const [, cenariosRes] = await Promise.all([
    requireSession(),
    supabase
      .from("planejamentos")
      .select(
        "id, nome, mes_inicial, planejamento_itens(id, tipo, descricao, valor, data, cartao_id, parcelas, mes_fim)",
      )
      .order("created_at", { ascending: false }),
  ]);
  const cenarios = (cenariosRes.data ?? []) as CenarioRow[];

  // Cada cartão mostra o pior mês do cenário, então todos precisam ser
  // simulados. Os dados reais são carregados uma vez só, numa janela que
  // cobre todos os cenários, e cada um usa a sua fatia.
  let resumos = new Map<string, ReturnType<typeof resumir>>();
  if (cenarios.length > 0) {
    const inicios = cenarios.map((c) => c.mes_inicial).sort();
    const primeiro = mesDaData(inicios[0]);
    const ultimo = mesDaData(inicios[inicios.length - 1]);
    const span =
      (ultimo.ano - primeiro.ano) * 12 +
      (ultimo.mes - primeiro.mes) +
      MESES_DO_PLANEJAMENTO;
    const { dados } = await carregarDadosSaldo(primeiro, span);
    resumos = new Map(
      cenarios.map((c) => [
        c.id,
        resumir(
          simular(
            dados,
            c.planejamento_itens,
            janelaDeMeses(mesDaData(c.mes_inicial), MESES_DO_PLANEJAMENTO),
          ),
        ),
      ]),
    );
  }

  return (
    <PlanejamentoDialogs>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:gap-7 md:p-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-heading text-3xl leading-tight md:text-[34px]">
              Planejamento
            </h2>
            <p className="mt-1.5 max-w-[60ch] text-[15px] text-neutral-700">
              Simule compras em cima da situação real e veja, mês a mês, se
              cabe no orçamento. Nada daqui entra nas contas de verdade.
            </p>
          </div>
          <NovoPlanejamento />
        </header>

        {cenarios.length === 0 ? (
          <Card>
            <div className="flex flex-col items-center gap-3 p-8 text-center">
              <CalendarRangeIcon
                className="size-8 text-neutral-500"
                strokeWidth={2.25}
              />
              <p className="max-w-[46ch] text-sm text-muted-foreground">
                Um cenário é um &ldquo;e se?&rdquo;: escolha o mês de partida,
                adicione as compras que está pensando em fazer e veja como
                ficam os próximos 12 meses.
              </p>
              <NovoPlanejamento rotulo="Criar o primeiro cenário" />
            </div>
          </Card>
        ) : (
          <div className="flex flex-col gap-2.5">
            {cenarios.map((c) => {
              const inicio = mesDaData(c.mes_inicial);
              const fim = mesDaParcela(inicio, MESES_DO_PLANEJAMENTO - 1);
              const resumo = resumos.get(c.id);
              const pior = resumo?.piorMes;
              const qtd = c.planejamento_itens.length;
              return (
                <div
                  key={c.id}
                  className="flex items-center gap-3 rounded-[26px] bg-card py-2 pl-2 pr-3"
                >
                  <Link
                    href={`/planejamento/${c.id}`}
                    className="flex min-w-0 flex-1 items-center gap-4 rounded-[22px] px-3 py-2 hover:bg-surface-soft"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold">
                        {c.nome}
                      </p>
                      <p className="truncate text-[13px] text-neutral-700">
                        {rotuloMesCurto(inicio)} → {rotuloMesCurto(fim)} ·{" "}
                        {qtd === 0
                          ? "sem compras"
                          : `${qtd} ${qtd === 1 ? "compra" : "compras"}`}
                      </p>
                    </div>
                    {pior && (
                      <div className="shrink-0 text-right">
                        <p className="text-[11px] uppercase tracking-widest text-neutral-600">
                          Pior mês
                        </p>
                        <p
                          className={`text-[14px] font-medium tabular-nums ${
                            pior.negativo ? "text-destructive" : ""
                          }`}
                        >
                          {rotuloMesCurto(pior.mes)} ·{" "}
                          {formatBRL(pior.sobraSimulada)}
                        </p>
                      </div>
                    )}
                    <ChevronRightIcon
                      className="size-4 shrink-0 text-neutral-500"
                      strokeWidth={2.75}
                    />
                  </Link>
                  <EditarPlanejamento
                    linha={{ id: c.id, nome: c.nome, mes_inicial: c.mes_inicial }}
                  />
                  <PlanejamentoActionsMenu id={c.id} nome={c.nome} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </PlanejamentoDialogs>
  );
}
