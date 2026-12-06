"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CopyIcon, FileUpIcon, Loader2Icon, SearchCheckIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatBRL } from "@/lib/format";
import type { MesRef } from "@/lib/mes";
import type { CartaoFatura } from "@/lib/cartao-calc";
import type { CategoriaOpcao } from "@/lib/categorias";
import { QUEM_CASAL, type MembroOpcao } from "@/lib/membros";
import {
  conferir,
  dataDaCompra,
  lerFatura,
  limparDescricao,
  promptParaClaude,
  sugerirClassificacao,
  valorTotalDaLinha,
  type CompraDoHistorico,
  type ItemConferido,
  type ItemEsperado,
  type LeituraFatura,
  type LinhaFatura,
} from "@/lib/conferencia-fatura";
import { cadastrarComprasConferidas } from "./actions";

type Props = {
  cartaoId: string;
  label: string;
  mes: MesRef;
  cartao: CartaoFatura;
  esperados: ItemEsperado[];
  historico: CompraDoHistorico[];
  categorias: CategoriaOpcao[];
  membros: MembroOpcao[];
  userId: string;
};

/** O que o usuário pode mudar numa linha marcável. */
type Edicao = {
  marcado: boolean;
  descricao: string;
  quem: string; // "" = não especificado
  categoria: string; // "" = sem categoria
};

const CAMPO =
  "h-9 w-full min-w-0 rounded-full border border-input bg-card px-4 text-base md:text-sm text-foreground outline-none transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/30";

function formatDataBR(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y.slice(2)}`;
}

function parcelaTexto(parcela: number | null, total: number | null): string {
  return parcela && total ? `${parcela}/${total}` : "à vista";
}

/**
 * Uma linha da fatura que pode ser cadastrada. Fica fora de `ConferirCliente`
 * de propósito: declarada lá dentro, seria um componente novo a cada render e
 * o campo de descrição perderia o foco a cada letra digitada.
 */
function LinhaMarcavel({
  linha,
  item,
  motivo,
  ed,
  editar,
  cartao,
  mes,
  membros,
  categorias,
}: {
  linha: LinhaFatura;
  item?: ItemEsperado;
  motivo?: string;
  ed: Edicao | undefined;
  editar: (n: number, campo: Partial<Edicao>) => void;
  cartao: CartaoFatura;
  mes: MesRef;
  membros: MembroOpcao[];
  categorias: CategoriaOpcao[];
}) {
  if (!ed) return null;
  const id = `linha-${linha.linha}`;
  return (
    <li className="flex flex-col gap-3 p-4 md:p-5">
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          checked={ed.marcado}
          onChange={(e) => editar(linha.linha, { marcado: e.target.checked })}
          className="mt-0.5 size-5 shrink-0 accent-[var(--primary)]"
          aria-label={`Cadastrar ${linha.descricao}`}
        />
        <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
          <p className="font-medium break-words">{linha.descricao}</p>
          <p className="text-xs text-muted-foreground">
            {formatDataBR(linha.data)} · {parcelaTexto(linha.parcela, linha.totalParcelas)}
            {linha.totalParcelas ? (
              <>
                {" "}· total{" "}
                <span className="tabular-nums">
                  {formatBRL(valorTotalDaLinha(linha))}
                </span>
              </>
            ) : null}
            {" "}· compra em {formatDataBR(dataDaCompra(linha, cartao, mes))}
          </p>
        </label>
        <p className="shrink-0 text-sm font-medium tabular-nums">
          {formatBRL(linha.valor)}
        </p>
      </div>

      {item && (
        <div className="ml-8 rounded-2xl bg-muted/60 px-3 py-2 text-xs">
          <p className="text-muted-foreground">
            Talvez seja ({motivo}):
          </p>
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-medium">
              {item.descricao}
              {item.tipo === "assinatura" && (
                <Badge variant="neutral" className="ml-2 text-[10px]">
                  assinatura
                </Badge>
              )}
            </span>
            <span className="tabular-nums">
              {parcelaTexto(item.parcela, item.totalParcelas)} ·{" "}
              {formatBRL(item.valor)}
            </span>
          </p>
        </div>
      )}

      {ed.marcado && (
        <div className="ml-8 grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_1fr]">
          <input
            className={CAMPO}
            value={ed.descricao}
            onChange={(e) => editar(linha.linha, { descricao: e.target.value })}
            aria-label="Descrição"
            placeholder="Descrição"
          />
          <select
            className={CAMPO}
            value={ed.quem}
            onChange={(e) => editar(linha.linha, { quem: e.target.value })}
            aria-label="Quem gastou"
          >
            <option value="">Quem gastou: —</option>
            {membros.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
            <option value={QUEM_CASAL}>Casal</option>
          </select>
          <select
            className={CAMPO}
            value={ed.categoria}
            onChange={(e) => editar(linha.linha, { categoria: e.target.value })}
            aria-label="Categoria"
          >
            <option value="">Sem categoria</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.emoji ? `${c.emoji} ` : ""}
                {c.nome}
              </option>
            ))}
          </select>
        </div>
      )}
    </li>
  );
}

export function ConferirCliente({
  cartaoId,
  label,
  mes,
  cartao,
  esperados,
  historico,
  categorias,
  membros,
  userId,
}: Props) {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [leitura, setLeitura] = useState<LeituraFatura | null>(null);
  const [edicoes, setEdicoes] = useState<Record<number, Partial<Edicao>>>({});
  const [salvando, startSalvar] = useTransition();

  const prompt = useMemo(() => promptParaClaude(label, mes), [label, mes]);

  // Recalcula com os esperados mais recentes: depois do `router.refresh()`,
  // as compras recém-cadastradas passam para "bateu" sozinhas.
  const resultado = useMemo(
    () => (leitura ? conferir(leitura.linhas, esperados) : null),
    [leitura, esperados],
  );

  function padrao(linha: LinhaFatura, marcado: boolean): Edicao {
    const palpite = sugerirClassificacao(linha.descricao, historico);
    return {
      marcado,
      descricao: limparDescricao(linha.descricao),
      quem: palpite.quem_gastou ?? userId,
      categoria: palpite.categoria_id ?? "",
    };
  }

  // Linhas que podem ser cadastradas, com o estado efetivo (padrão + edições).
  const marcaveis = useMemo(() => {
    if (!resultado) return [];
    const lista: { linha: LinhaFatura; edicao: Edicao }[] = [];
    for (const p of resultado.talvez) {
      lista.push({
        linha: p.linha,
        edicao: { ...padrao(p.linha, false), ...edicoes[p.linha.linha] },
      });
    }
    for (const l of resultado.naoEncontradas) {
      lista.push({
        linha: l,
        edicao: { ...padrao(l, true), ...edicoes[l.linha] },
      });
    }
    return lista;
    // `padrao` só depende de historico/userId, que vêm das props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultado, edicoes, historico, userId]);

  const porLinha = useMemo(
    () => new Map(marcaveis.map((m) => [m.linha.linha, m.edicao])),
    [marcaveis],
  );

  const selecionadas = marcaveis.filter((m) => m.edicao.marcado);
  const totalSelecionado = selecionadas.reduce(
    (s, m) => s + valorTotalDaLinha(m.linha),
    0,
  );

  function editar(n: number, campo: Partial<Edicao>) {
    setEdicoes((atual) => ({ ...atual, [n]: { ...atual[n], ...campo } }));
  }

  async function copiarPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      toast.success("Texto copiado. Cole no claude.ai.");
    } catch {
      toast.error("Não consegui copiar. Selecione o texto e copie manualmente.");
    }
  }

  async function lerArquivo(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    setTexto(await arquivo.text());
  }

  function conferirTexto() {
    setLeitura(lerFatura(texto));
    setEdicoes({});
  }

  function cadastrar() {
    const itens: ItemConferido[] = [];
    for (const { linha, edicao } of selecionadas) {
      const descricao = edicao.descricao.trim();
      if (!descricao) {
        toast.error(`Linha ${linha.linha}: preencha a descrição.`);
        return;
      }
      itens.push({
        descricao,
        valor_total: valorTotalDaLinha(linha),
        data_compra: dataDaCompra(linha, cartao, mes),
        parcelas: linha.totalParcelas ?? 1,
        categoria_id: edicao.categoria || null,
        quem_gastou: edicao.quem || null,
      });
    }
    if (itens.length === 0) return;

    startSalvar(async () => {
      const res = await cadastrarComprasConferidas(cartaoId, itens);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      const n = res.quantidade ?? itens.length;
      toast.success(
        `${n} ${n === 1 ? "compra cadastrada" : "compras cadastradas"}.`,
      );
      setEdicoes({});
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <div className="flex flex-col gap-3 p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-heading text-lg">1. Peça ao claude.ai</h3>
            <Button variant="outline" size="sm" onClick={copiarPrompt}>
              <CopyIcon />
              Copiar
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            Com o conector do seu banco ativo no claude.ai, cole este pedido e
            copie a resposta.
          </p>
          <pre className="max-h-56 overflow-auto rounded-2xl bg-muted/60 p-4 text-xs whitespace-pre-wrap">
            {prompt}
          </pre>
        </div>
      </Card>

      <Card>
        <div className="flex flex-col gap-3 p-5 md:p-6">
          <h3 className="font-heading text-lg">2. Cole aqui a resposta</h3>
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={8}
            spellCheck={false}
            placeholder={"data;descricao;valor;parcela\n2026-11-03;NETSHOES;89,90;3/10"}
            className="w-full min-w-0 rounded-2xl border border-input bg-card px-4 py-3 font-mono text-base md:text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/30"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={conferirTexto} disabled={!texto.trim()}>
              <SearchCheckIcon />
              Conferir
            </Button>
            <Button
              variant="outline"
              nativeButton={false}
              render={
                <label className="cursor-pointer">
                  <FileUpIcon />
                  Enviar arquivo .csv
                  <input
                    type="file"
                    accept=".csv,.txt,text/csv,text/plain"
                    className="sr-only"
                    onChange={lerArquivo}
                  />
                </label>
              }
            />
          </div>
        </div>
      </Card>

      {leitura && resultado && (
        <>
          {(leitura.erros.length > 0 || leitura.ignoradas > 0) && (
            <Card>
              <div className="flex flex-col gap-2 p-5 text-sm">
                {leitura.erros.length > 0 && (
                  <>
                    <p className="font-medium text-destructive">
                      {leitura.erros.length}{" "}
                      {leitura.erros.length === 1
                        ? "linha não foi lida"
                        : "linhas não foram lidas"}
                    </p>
                    <ul className="text-xs text-muted-foreground">
                      {leitura.erros.map((e) => (
                        <li key={e.linha}>
                          Linha {e.linha}: {e.mensagem}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {leitura.ignoradas > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {leitura.ignoradas}{" "}
                    {leitura.ignoradas === 1
                      ? "linha ignorada"
                      : "linhas ignoradas"}{" "}
                    (estornos, créditos ou pagamento da fatura).
                  </p>
                )}
              </div>
            </Card>
          )}

          <Card>
            <details className="group p-5">
              <summary className="cursor-pointer list-none font-heading text-lg">
                ✓ {resultado.bateu.length}{" "}
                {resultado.bateu.length === 1 ? "compra bate" : "compras batem"}{" "}
                com o app
                <span className="ml-2 text-xs text-muted-foreground group-open:hidden">
                  ver
                </span>
              </summary>
              <ul className="mt-3 flex flex-col divide-y divide-border/60 text-sm">
                {resultado.bateu.map((p) => (
                  <li
                    key={p.linha.linha}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 py-2"
                  >
                    <span className="min-w-0">
                      {p.linha.descricao}
                      <span className="text-muted-foreground">
                        {" "}↔ {p.item.descricao}
                      </span>
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {parcelaTexto(p.linha.parcela, p.linha.totalParcelas)} ·{" "}
                      {formatBRL(p.linha.valor)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          </Card>

          {resultado.talvez.length > 0 && (
            <section className="flex flex-col gap-3">
              <div className="px-1">
                <h3 className="font-heading text-lg">
                  Talvez seja ({resultado.talvez.length})
                </h3>
                <p className="text-xs text-muted-foreground">
                  Parecem com algo já lançado. Marque só se for uma compra
                  diferente.
                </p>
              </div>
              <Card>
                <ul className="flex flex-col divide-y divide-border/60">
                  {resultado.talvez.map((p) => (
                    <LinhaMarcavel
                      key={p.linha.linha}
                      linha={p.linha}
                      item={p.item}
                      motivo={p.motivo}
                      ed={porLinha.get(p.linha.linha)}
                      editar={editar}
                      cartao={cartao}
                      mes={mes}
                      membros={membros}
                      categorias={categorias}
                    />
                  ))}
                </ul>
              </Card>
            </section>
          )}

          <section className="flex flex-col gap-3">
            <div className="px-1">
              <h3 className="font-heading text-lg">
                Não encontradas ({resultado.naoEncontradas.length})
              </h3>
              <p className="text-xs text-muted-foreground">
                Estão na fatura e não no app. Desmarque as que você lançou com
                outro nome ou valor.
              </p>
            </div>
            {resultado.naoEncontradas.length === 0 ? (
              <Card>
                <p className="p-6 text-center text-sm text-muted-foreground">
                  Tudo da fatura já está no app.
                </p>
              </Card>
            ) : (
              <Card>
                <ul className="flex flex-col divide-y divide-border/60">
                  {resultado.naoEncontradas.map((l) => (
                    <LinhaMarcavel
                      key={l.linha}
                      linha={l}
                      ed={porLinha.get(l.linha)}
                      editar={editar}
                      cartao={cartao}
                      mes={mes}
                      membros={membros}
                      categorias={categorias}
                    />
                  ))}
                </ul>
              </Card>
            )}
          </section>

          {resultado.semCorrespondencia.length > 0 && (
            <Card>
              <details className="p-5">
                <summary className="cursor-pointer list-none font-heading text-base">
                  {resultado.semCorrespondencia.length} no app mas não vieram
                  na fatura
                </summary>
                <p className="mt-1 text-xs text-muted-foreground">
                  Só para conferência: pode ser compra no cartão errado ou com
                  valor diferente.
                </p>
                <ul className="mt-3 flex flex-col divide-y divide-border/60 text-sm">
                  {resultado.semCorrespondencia.map((i) => (
                    <li
                      key={`${i.tipo}:${i.id}`}
                      className="flex flex-wrap items-baseline justify-between gap-x-3 py-2"
                    >
                      <span>
                        {i.descricao}
                        {i.tipo === "assinatura" && (
                          <Badge variant="neutral" className="ml-2 text-[10px]">
                            assinatura
                          </Badge>
                        )}
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {parcelaTexto(i.parcela, i.totalParcelas)} ·{" "}
                        {formatBRL(i.valor)}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </Card>
          )}

          {marcaveis.length > 0 && (
            // Gruda acima do bottom-nav, como o campo do mercado.
            <div className="sticky bottom-(--altura-barra-inferior) -mx-4 flex items-center justify-between gap-3 border-t border-border/60 bg-background/95 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
              <p className="text-sm text-muted-foreground">
                {selecionadas.length}{" "}
                {selecionadas.length === 1 ? "marcada" : "marcadas"} ·{" "}
                <span className="tabular-nums text-foreground">
                  {formatBRL(totalSelecionado)}
                </span>
              </p>
              <Button
                onClick={cadastrar}
                disabled={selecionadas.length === 0 || salvando}
              >
                {salvando && <Loader2Icon className="animate-spin" />}
                Cadastrar {selecionadas.length}{" "}
                {selecionadas.length === 1 ? "compra" : "compras"}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
