-- =====================================================================
-- Crédito no cartão (estorno / reembolso)
-- =====================================================================
-- Um crédito é uma compra de valor NEGATIVO, sempre à vista. Fica em
-- `compras_cartao` pra todo relatório que já lê compras enxergá-lo; a
-- fatura (`faturaDoMes`) abate o crédito e leva a sobra pro mês seguinte.
-- =====================================================================

alter table public.compras_cartao
  drop constraint if exists compras_cartao_valor_total_check;

alter table public.compras_cartao
  add constraint compras_cartao_valor_total_check
  check (valor_total >= 0 or (valor_total < 0 and parcelas = 1));
