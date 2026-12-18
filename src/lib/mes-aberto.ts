import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { buildMes, mesAtual, parseMesParam, type MesRef } from "@/lib/mes";

/**
 * Mês que o casal está tocando: o que "Fechar mês" deixou aberto, ou o do
 * calendário enquanto nunca fecharam nenhum. Memoizado por request.
 */
export const getMesAberto = cache(async (): Promise<MesRef> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("casais")
    .select("mes_aberto")
    .maybeSingle<{ mes_aberto: string | null }>();

  const m = data?.mes_aberto
    ? /^(\d{4})-(\d{2})/.exec(data.mes_aberto)
    : null;
  return m ? buildMes(Number(m[1]), Number(m[2])) : mesAtual();
});

/**
 * Substitui `parseMesParam` nas páginas: com `?mes=` válido ele manda; sem,
 * cai no mês aberto em vez do calendário.
 */
export async function resolverMes(mesParam: string | undefined): Promise<MesRef> {
  if (mesParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(mesParam)) {
    return parseMesParam(mesParam);
  }
  return getMesAberto();
}
