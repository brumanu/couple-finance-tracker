-- =====================================================================
-- Planejamento de gastos — cenários de "e se a gente comprasse isso?"
-- =====================================================================
-- Um cenário guarda SÓ as compras simuladas. A situação real não é
-- copiada: a tela carrega os dados de verdade e aplica os itens por cima,
-- em memória, rodando a mesma fórmula da sobra do dashboard
-- (`calcularSaldoMes`). Assim o cenário acompanha a realidade e o número
-- nunca diverge entre telas.
--
-- Nada daqui entra em soma nenhuma do resto do app.
--
-- Spec: docs/superpowers/specs/2026-10-10-planejamento-de-gastos-design.md
-- =====================================================================

create table if not exists public.planejamentos (
  id           uuid primary key default gen_random_uuid(),
  casal_id     uuid not null default public.current_casal_id()
               references public.casais(id) on delete cascade,
  nome         text not null check (btrim(nome) <> ''),
  -- Início da janela de 12 meses. Sempre dia 1.
  mes_inicial  date not null check (extract(day from mes_inicial) = 1),
  criado_por   uuid default auth.uid()
               references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);

create index if not exists planejamentos_casal_idx
  on public.planejamentos(casal_id, created_at desc);

-- ---------------------------------------------------------------------
-- Itens simulados
-- ---------------------------------------------------------------------
-- `valor` e `data` mudam de sentido conforme o tipo:
--   avista    → valor total;           data = dia 1 do mês em que sai
--   parcelada → valor TOTAL da compra; data = data da compra (define a
--               fatura da 1ª parcela pelo fechamento do cartão)
--   mensal    → valor de cada mês;     data = dia 1 do mês de início
--
-- `casal_id` repete o do cenário pra a policy ser a mesma linha simples
-- do resto do schema; a trigger garante que os dois batem.
--
-- Cartão excluído leva junto os itens parcelados nele: simular compra num
-- cartão que não existe mais não significa nada.

create table if not exists public.planejamento_itens (
  id               uuid primary key default gen_random_uuid(),
  planejamento_id  uuid not null
                   references public.planejamentos(id) on delete cascade,
  casal_id         uuid not null default public.current_casal_id()
                   references public.casais(id) on delete cascade,
  tipo             text not null
                   check (tipo in ('avista', 'parcelada', 'mensal')),
  descricao        text not null check (btrim(descricao) <> ''),
  valor            numeric(12,2) not null check (valor > 0),
  data             date not null,
  cartao_id        uuid references public.cartoes(id) on delete cascade,
  parcelas         smallint check (parcelas between 1 and 60),
  mes_fim          date check (mes_fim is null or extract(day from mes_fim) = 1),
  created_at       timestamptz not null default now(),

  constraint planejamento_itens_campos_por_tipo check (
    case tipo
      when 'avista' then
        cartao_id is null and parcelas is null and mes_fim is null
        and extract(day from data) = 1
      when 'parcelada' then
        cartao_id is not null and parcelas is not null and mes_fim is null
      when 'mensal' then
        cartao_id is null and parcelas is null
        and extract(day from data) = 1
        and (mes_fim is null or mes_fim >= data)
    end
  )
);

create index if not exists planejamento_itens_planejamento_idx
  on public.planejamento_itens(planejamento_id);
-- FK sem índice deixa o `on delete cascade` de cartões varrendo a tabela.
create index if not exists planejamento_itens_cartao_idx
  on public.planejamento_itens(cartao_id)
  where cartao_id is not null;

-- ---------------------------------------------------------------------
-- Integridade entre casais (mesma trigger da 0013)
-- ---------------------------------------------------------------------

drop trigger if exists planejamento_itens_mesmo_casal_plano on public.planejamento_itens;
create trigger planejamento_itens_mesmo_casal_plano
  before insert or update on public.planejamento_itens
  for each row execute function public.assert_mesmo_casal('planejamentos', 'planejamento_id');

drop trigger if exists planejamento_itens_mesmo_casal_cartao on public.planejamento_itens;
create trigger planejamento_itens_mesmo_casal_cartao
  before insert or update on public.planejamento_itens
  for each row execute function public.assert_mesmo_casal('cartoes', 'cartao_id');

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------

alter table public.planejamentos enable row level security;
alter table public.planejamento_itens enable row level security;

drop policy if exists "planejamentos_scope" on public.planejamentos;
create policy "planejamentos_scope" on public.planejamentos
  for all
  using (casal_id = public.current_casal_id())
  with check (casal_id = public.current_casal_id());

drop policy if exists "planejamento_itens_scope" on public.planejamento_itens;
create policy "planejamento_itens_scope" on public.planejamento_itens
  for all
  using (casal_id = public.current_casal_id())
  with check (casal_id = public.current_casal_id());
