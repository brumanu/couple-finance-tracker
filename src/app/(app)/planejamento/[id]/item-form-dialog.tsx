"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BancoIcone } from "@/lib/bancos-icones";
import { formatBRL, parseBRLInput } from "@/lib/format";
import { chaveDoMes, hojeISO } from "@/lib/mes";
import { mesPrimeiraParcela, valoresParcelas } from "@/lib/cartao-calc";
import type { CartaoOpcao } from "@/lib/cartoes-selection";
import {
  TIPOS_ITEM,
  TIPO_ITEM_LABEL,
  rotuloMesCurto,
  type ItemPlanejamento,
  type TipoItem,
} from "@/lib/planejamento";
import {
  useFormDialog,
  type PropsDialogControlado,
} from "@/lib/form-dialog";
import { CampoForm, FormDialogShell } from "@/components/form-dialog-shell";
import {
  createItemPlanejamento,
  updateItemPlanejamento,
  type PlanejamentoFormState,
} from "../actions";

/** Cartão ativo com os dias que decidem em qual fatura a compra cai. */
export type CartaoDoPlanejamento = CartaoOpcao & {
  dia_fechamento: number;
  dia_vencimento: number;
};

type Props = PropsDialogControlado & {
  planejamentoId: string;
  /** Primeiro dia do mês inicial do cenário — nada pode ser antes dele. */
  mesInicial: string;
  cartoes: CartaoDoPlanejamento[];
  item?: ItemPlanejamento;
};

function valorEmTexto(v: number | string | undefined): string {
  return v != null ? Number(v).toFixed(2).replace(".", ",") : "";
}

export function ItemFormDialog({
  planejamentoId,
  mesInicial,
  cartoes,
  item,
  trigger,
  defaultOpen,
  onClose,
}: Props) {
  const isEdit = Boolean(item);
  const chaveInicial = chaveDoMes(mesInicial);
  // Compra parcelada nasce hoje, ou no dia 1 do cenário se ele começa depois.
  const hoje = hojeISO();
  const dataCompraPadrao = hoje >= mesInicial ? hoje : mesInicial;

  const [tipo, setTipo] = useState<TipoItem>(item?.tipo ?? "avista");
  const [cartaoId, setCartaoId] = useState(
    item?.cartao_id ?? cartoes[0]?.id ?? "",
  );
  // Controlados só pra a prévia "10x de R$ 250 · 1ª parcela em dez/2026".
  const [valor, setValor] = useState(valorEmTexto(item?.valor));
  const [parcelas, setParcelas] = useState(String(item?.parcelas ?? 10));
  const [dataCompra, setDataCompra] = useState(
    item?.tipo === "parcelada" ? item.data : dataCompraPadrao,
  );

  const ctrl = useFormDialog<PlanejamentoFormState>({
    action: isEdit
      ? updateItemPlanejamento.bind(null, planejamentoId, item!.id)
      : createItemPlanejamento.bind(null, planejamentoId),
    sucesso: isEdit ? "Compra simulada atualizada." : "Compra simulada adicionada.",
    defaultOpen,
    onClose,
  });

  const cartao = cartoes.find((c) => c.id === cartaoId);
  const previa = (() => {
    const total = parseBRLInput(valor);
    const n = Number(parcelas);
    if (!cartao || !total || !Number.isInteger(n) || n < 1 || n > 60) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataCompra)) return null;
    const primeira = mesPrimeiraParcela(dataCompra, cartao);
    const [valorParcela] = valoresParcelas(total, n);
    return `${n}x de ${formatBRL(valorParcela)} · 1ª parcela na fatura de ${rotuloMesCurto(primeira)}`;
  })();

  const semCartao = tipo === "parcelada" && cartoes.length === 0;

  return (
    <FormDialogShell
      ctrl={ctrl}
      trigger={trigger}
      rotuloNovo="Adicionar compra"
      titulo={isEdit ? "Editar compra simulada" : "Adicionar compra"}
      descricao="Só existe neste cenário — não vira despesa nem compra no cartão."
    >
      <input type="hidden" name="tipo" value={tipo} />
      {isEdit ? (
        <p className="text-[13px] text-neutral-700">
          Tipo: <strong>{TIPO_ITEM_LABEL[tipo]}</strong>. Pra trocar o tipo,
          exclua e adicione de novo.
        </p>
      ) : (
        <CampoForm rotulo="Como vai pagar">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted/60 p-1">
            {TIPOS_ITEM.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTipo(t)}
                aria-pressed={tipo === t}
                className={`rounded-lg px-2 py-1.5 text-[13px] font-medium transition-colors ${
                  tipo === t
                    ? "bg-card text-foreground shadow-sm"
                    : "text-neutral-700 hover:text-foreground"
                }`}
              >
                {t === "avista" ? "À vista" : t === "parcelada" ? "Parcelado" : "Mensal"}
              </button>
            ))}
          </div>
        </CampoForm>
      )}

      <CampoForm htmlFor="descricao" rotulo="O que é">
        <Input
          id="descricao"
          name="descricao"
          required
          maxLength={120}
          defaultValue={item?.descricao ?? ""}
          placeholder={
            tipo === "mensal" ? "Ex: Academia, Plano de saúde" : "Ex: Celular novo, Viagem"
          }
        />
      </CampoForm>

      <CampoForm
        htmlFor="valor"
        rotulo={
          tipo === "parcelada"
            ? "Valor total"
            : tipo === "mensal"
              ? "Valor por mês"
              : "Valor"
        }
      >
        <Input
          id="valor"
          name="valor"
          inputMode="decimal"
          required
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          placeholder="Ex: 2500,00"
        />
      </CampoForm>

      {tipo === "avista" && (
        <CampoForm htmlFor="mes" rotulo="Mês em que sai">
          <Input
            id="mes"
            name="mes"
            type="month"
            required
            min={chaveInicial}
            defaultValue={item?.tipo === "avista" ? chaveDoMes(item.data) : chaveInicial}
          />
        </CampoForm>
      )}

      {tipo === "parcelada" &&
        (semCartao ? (
          <p className="text-sm text-muted-foreground">
            Nenhum cartão ativo. Cadastre um cartão pra simular compra
            parcelada.
          </p>
        ) : (
          <>
            <CampoForm htmlFor="cartao_id" rotulo="Cartão">
              <input type="hidden" name="cartao_id" value={cartaoId} />
              <Select value={cartaoId} onValueChange={(v) => v && setCartaoId(v)}>
                <SelectTrigger id="cartao_id" className="w-full">
                  <SelectValue>
                    {cartao ? (
                      <span className="inline-flex items-center gap-2">
                        <BancoIcone
                          icone={cartao.bancoIcone}
                          corFallback={cartao.bancoCor}
                          nomeFallback={cartao.bancoNome}
                          size={20}
                        />
                        <span>{cartao.label}</span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Escolha</span>
                    )}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {cartoes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="inline-flex items-center gap-2">
                        <BancoIcone
                          icone={c.bancoIcone}
                          corFallback={c.bancoCor}
                          nomeFallback={c.bancoNome}
                          size={20}
                        />
                        <span>{c.label}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CampoForm>

            <div className="grid grid-cols-2 gap-3">
              <CampoForm htmlFor="parcelas" rotulo="Parcelas">
                <Input
                  id="parcelas"
                  name="parcelas"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={60}
                  required
                  value={parcelas}
                  onChange={(e) => setParcelas(e.target.value)}
                />
              </CampoForm>
              <CampoForm htmlFor="data_compra" rotulo="Data da compra">
                <Input
                  id="data_compra"
                  name="data_compra"
                  type="date"
                  required
                  min={mesInicial}
                  value={dataCompra}
                  onChange={(e) => setDataCompra(e.target.value)}
                />
              </CampoForm>
            </div>
            {previa && (
              <p className="-mt-1 text-[13px] text-neutral-700">{previa}</p>
            )}
          </>
        ))}

      {tipo === "mensal" && (
        <div className="grid grid-cols-2 gap-3">
          <CampoForm htmlFor="mes_inicio" rotulo="Começa em">
            <Input
              id="mes_inicio"
              name="mes_inicio"
              type="month"
              required
              min={chaveInicial}
              defaultValue={item?.tipo === "mensal" ? chaveDoMes(item.data) : chaveInicial}
            />
          </CampoForm>
          <CampoForm htmlFor="mes_fim" rotulo="Termina em (opcional)">
            <Input
              id="mes_fim"
              name="mes_fim"
              type="month"
              min={chaveInicial}
              defaultValue={item?.mes_fim ? chaveDoMes(item.mes_fim) : ""}
            />
          </CampoForm>
        </div>
      )}
    </FormDialogShell>
  );
}
