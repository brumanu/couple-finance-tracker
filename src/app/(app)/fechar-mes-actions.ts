"use server";

import { revalidatePath } from "next/cache";
import { mesProximo, parseMesParam } from "@/lib/mes";
import { clienteAutenticado, erroAmigavel, type EstadoForm } from "@/lib/acoes";

/**
 * Marca o mês como pago e passa o casal pro seguinte. Recebe o mês que o
 * usuário viu ao clicar (não o do banco), então um duplo clique ou o outro
 * do casal fechando junto não pula dois meses: o fechamento é idempotente
 * pra aquele mês.
 */
export async function fecharMes(chaveMes: string): Promise<EstadoForm> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(chaveMes)) {
    return { error: "Mês inválido." };
  }
  const sessao = await clienteAutenticado();
  if ("erro" in sessao) return { error: sessao.erro };

  const proximo = mesProximo(parseMesParam(chaveMes));
  const { error } = await sessao.supabase
    .from("casais")
    .update({ mes_aberto: proximo.primeiroDia })
    // Só avança se o aberto ainda for o mês que foi fechado.
    .or(`mes_aberto.is.null,mes_aberto.lt.${proximo.primeiroDia}`);
  if (error) return { error: erroAmigavel(error) };

  revalidatePath("/", "layout");
  return { ok: true };
}
