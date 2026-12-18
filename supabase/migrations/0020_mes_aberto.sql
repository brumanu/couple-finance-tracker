-- =====================================================================
-- Fechar mês — qual mês o casal está tocando agora
-- =====================================================================
-- `mes_aberto` é o mês que as telas mostram quando a URL não traz `?mes=`.
-- Nulo = segue o calendário (comportamento de antes). "Fechar mês" avança
-- esta data pro mês seguinte, dizendo que tudo do atual já foi pago.
-- Sempre dia 1. A policy `casais_scope` (for all) já cobre o update.
-- =====================================================================

alter table public.casais
  add column if not exists mes_aberto date
  check (mes_aberto is null or extract(day from mes_aberto) = 1);
