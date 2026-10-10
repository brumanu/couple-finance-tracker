"use client";

import dynamic from "next/dynamic";
import { criarDialogDeLista } from "@/lib/dialog-de-lista";
import type { PlanejamentoRow } from "./planejamento-form-dialog";

const Formulario = dynamic(() =>
  import("./planejamento-form-dialog").then((m) => m.PlanejamentoFormDialog),
);

const { Provider, BotaoNovo, BotaoEditar } =
  criarDialogDeLista<PlanejamentoRow>({ rotuloNovo: "Novo cenário" });

export { BotaoNovo as NovoPlanejamento, BotaoEditar as EditarPlanejamento };

export function PlanejamentoDialogs({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Provider
      render={(item, fechar) => (
        <Formulario
          key={item?.id ?? "novo"}
          item={item ?? undefined}
          defaultOpen
          onClose={fechar}
          trigger={null}
        />
      )}
    >
      {children}
    </Provider>
  );
}
