# Planejamento de gastos — desenho

Data: 10/10/2026 · Aprovado pelo usuário em chat, seção por seção, antes da
implementação.

## Problema

Antes de uma compra grande o casal quer saber se ela cabe: "se eu parcelar o
celular em 10x e entrar na academia em janeiro, algum mês fica no vermelho?".
Hoje a única forma é fazer a conta de cabeça em cima da projeção do
dashboard. A ideia é escolher um mês inicial, trabalhar numa "cópia" da
situação financeira, adicionar compras de mentira e ver como fica — sem
encostar nos dados reais.

## Escopo

- **Cenários salvos com nome** ("Viagem dezembro", "Trocar celular"), por
  casal: os dois veem e editam, como o resto do app.
- Cada cenário tem um **mês inicial** e mostra **12 meses fixos** a partir
  dele.
- Três tipos de item simulado:
  - **à vista** (débito/Pix): sai inteiro num mês;
  - **parcelada no cartão**: valor total, cartão e parcelas; cada parcela
    cai na fatura certa;
  - **gasto mensal novo**: valor por mês a partir de um mês, com ou sem fim.
- Critério de "dá pra comprar": **sobra mês a mês**, a mesma fórmula do
  dashboard. Mês negativo = não cabe.

Fora desta versão, de propósito:

- puxar itens de "Quero comprar" (compras futuras);
- efetivar um item simulado como lançamento real;
- renda extra simulada;
- categoria e "quem gastou" nos itens;
- sobra acumulada (caixa que passa de um mês pro outro);
- cópia offline (só `/mercado` vai pro cache, e continua assim).

## Abordagem: camada sobre a realidade

Não há cópia de dados. O cenário guarda **só os itens simulados**. Ao abrir,
o app carrega os dados reais da janela, converte cada item no formato que
`calcularSaldoMes` (`src/lib/sobra.ts`) já entende e roda a fórmula duas
vezes — sem e com os itens.

Por quê:

- o número é calculado pela mesma função do dashboard, então nunca diverge;
- parcela cai na fatura certa porque passa pelo mesmo `faturaDoMes`;
- o cenário acompanha a realidade: uma despesa real lançada amanhã já entra
  na simulação.

Consequência aceita: o cenário **não é congelado**. Se a realidade muda, o
resultado muda junto. Uma cópia de verdade (tabelas-sombra) foi descartada
porque desatualiza, duplica dados e exigiria uma segunda fórmula.

## Banco — migration `0019_planejamentos.sql`

Nenhuma tabela existente é alterada.

### `planejamentos`

| coluna        | tipo        | regra                                          |
|---------------|-------------|------------------------------------------------|
| `id`          | uuid pk     | `gen_random_uuid()`                            |
| `casal_id`    | uuid        | not null, FK `casais` on delete cascade        |
| `nome`        | text        | not null, `btrim(nome) <> ''`                  |
| `mes_inicial` | date        | not null, `extract(day from mes_inicial) = 1`  |
| `criado_por`  | uuid        | FK `profiles` on delete set null               |
| `created_at`  | timestamptz | not null default now()                         |

Índice: `(casal_id, created_at desc)`.

### `planejamento_itens`

| coluna            | tipo          | regra                                            |
|-------------------|---------------|--------------------------------------------------|
| `id`              | uuid pk       | `gen_random_uuid()`                              |
| `planejamento_id` | uuid          | not null, FK `planejamentos` on delete cascade   |
| `casal_id`        | uuid          | not null, FK `casais` on delete cascade          |
| `tipo`            | text          | `in ('avista', 'parcelada', 'mensal')`           |
| `descricao`       | text          | not null, `btrim(descricao) <> ''`               |
| `valor`           | numeric(12,2) | not null, `> 0`                                  |
| `data`            | date          | not null                                         |
| `cartao_id`       | uuid          | FK `cartoes` on delete cascade                   |
| `parcelas`        | smallint      | `between 1 and 60`                               |
| `mes_fim`         | date          | dia 1 quando presente                            |
| `created_at`      | timestamptz   | not null default now()                           |

Significado de `valor` e `data` por tipo:

| tipo        | `valor`              | `data`                                   |
|-------------|----------------------|------------------------------------------|
| `avista`    | total                | dia 1 do mês em que sai                  |
| `parcelada` | **valor total**      | data da compra (define a fatura da 1ª)   |
| `mensal`    | valor de cada mês    | dia 1 do mês de início                   |

`check` de consistência por tipo:

- `avista`: `cartao_id`, `parcelas` e `mes_fim` nulos; `data` no dia 1;
- `parcelada`: `cartao_id` e `parcelas` não nulos; `mes_fim` nulo;
- `mensal`: `cartao_id` e `parcelas` nulos; `data` no dia 1;
  `mes_fim is null or mes_fim >= data`.

`casal_id` fica repetido no item (em vez de RLS por join no pai) pra a
policy ser a mesma linha simples do resto do schema. A server action grava o
`casal_id` do cenário pai.

Índice: `(planejamento_id)`.

Cartão excluído apaga os itens parcelados nele (`on delete cascade`): uma
simulação num cartão que não existe mais não tem significado.

### RLS

Nas duas tabelas, igual a `compras_futuras`:

```sql
using (casal_id = public.current_casal_id())
with check (casal_id = public.current_casal_id())
```

## Cálculo

### `src/lib/sobra.ts` — extrair o carregamento

`getSaldoMensal` hoje busca as seis tabelas e calcula. A busca vira
`carregarDadosSaldo(inicio, quantosMeses): Promise<{ meses: MesRef[];
dados: DadosSaldo }>`, e `getSaldoMensal` passa a chamá-la. Mesma
assinatura, mesmo resultado, as mesmas consultas pro dashboard, "Quero
comprar" e planejamento.

### `src/lib/planejamento.ts` — puro, sem banco

```ts
type ItemPlanejamento = {
  id: string;
  tipo: "avista" | "parcelada" | "mensal";
  descricao: string;
  valor: number;
  data: string;          // YYYY-MM-DD
  cartao_id: string | null;
  parcelas: number | null;
  mes_fim: string | null;
};
```

**`aplicarItens(dados, itens): DadosSaldo`** devolve um objeto **novo**
(não altera `dados`). Cada item ganha id `sim:<id>`, o que impede que ele
colida com o mapa de contas fixas pagas de `calcularSaldoMes`:

| item        | vira                                                         |
|-------------|--------------------------------------------------------------|
| `avista`    | `LancamentoSaldo` `despesa_avulsa`, `data_referencia = data` |
| `parcelada` | `CompraCartaoInfo` com `valor_total = valor`, `data_compra = data`, `parcelas`, `parcelas_ja_pagas = 0` |
| `mensal`    | `ContaRecorrente` com `valor_previsto = valor`, `inicio_vigencia = data`, `fim_vigencia = mes_fim` |

`mes_fim` gravado no dia 1 basta pra `vigenteNoMes`, que compara
`fim_vigencia >= primeiroDia`.

**`simular(dados, itens, meses)`** devolve um resultado por mês:

```ts
type MesSimulado = {
  mes: MesRef;
  sobraReal: number;      // calcularSaldoMes(dados, mes).saldo
  sobraSimulada: number;  // calcularSaldoMes(aplicarItens(dados, itens), mes).saldo
  impacto: number;        // sobraReal - sobraSimulada
  itens: { itemId: string; rotulo: string; valor: number }[];
  negativo: boolean;      // sobraSimulada < 0
};
```

O detalhe de `itens` por mês ("Celular 3/10 — R$ 250") é calculado a partir
dos próprios itens, com o mesmo `faturaDoMes` pra parcelada; não é extraído
do total.

Resumo do cenário, também puro: quantos meses ficam negativos e o pior mês
(menor `sobraSimulada`), que é o que a lista de cenários mostra.

### Casos de borda

- **Cartão desativado depois de criar o item**: `carregarDadosSaldo` só traz
  cartões ativos, então o item sumiria da conta sem aviso. `simular` marca
  esses itens como `foraDaConta: "cartao_inativo"` e a tela mostra
  "não entra na conta: cartão desativado". O formulário só oferece cartões
  ativos.
- **Item antes do mês inicial**: proibido. Formulário e server action
  validam `data >= mes_inicial` (pra parcelada, compara o mês da data).
  Mudar o mês inicial de um cenário pra depois de itens existentes também é
  bloqueado, com mensagem dizendo quais itens impedem.
- **Item que continua depois da janela** (parcela 14/18, mensal sem fim):
  some da janela, mas a lista de itens mostra "termina em mai/2028" ou
  "sem fim".
- **Cenário sem itens**: mostra a sobra real e o convite "Adicione uma
  compra pra ver o impacto".

### Testes (vitest) — `src/lib/planejamento.test.ts`

- à vista cai inteira no mês da `data` e em nenhum outro;
- parcelada com `data` antes e depois do fechamento do cartão desloca o mês
  da 1ª parcela;
- parcelada em 10x espalha 10 parcelas e a soma bate com o total;
- mensal sem fim vale em todos os meses a partir do início; com fim, para no
  mês de fim (inclusive);
- `aplicarItens` não altera o objeto de entrada;
- em todo mês, `sobraReal - impacto === sobraSimulada`;
- item com cartão fora de `dados.cartoes` vira `foraDaConta` e não mexe na
  sobra;
- id `sim:` não interfere numa conta fixa real paga no mesmo mês.

## Telas

Menu: item **"Planejamento"** no grupo **Planos** de
`src/components/nav/nav-items.ts`, ao lado de "Quero comprar". Fora da
barra inferior.

### `/planejamento` — lista de cenários

- Um cartão por cenário: nome, período ("out/2026 → set/2027"), número de
  itens e o pior mês, em vermelho quando negativo
  ("pior mês: mar/2027, −R$ 420").
- Botão **Novo cenário**: diálogo com nome e mês inicial (padrão: mês
  atual). Ao criar, vai direto pro cenário.
- Menu "⋯": renomear (inclui mudar o mês inicial), duplicar, excluir.
  Duplicar copia cenário e itens com nome "<nome> (cópia)".
- Lista vazia: explicação curta do que é um cenário + botão.

Como cada cartão precisa do pior mês, a página carrega os dados reais uma
vez pela janela que cobre todos os cenários (do menor `mes_inicial` até o
maior + 11) e roda `simular` por cenário em memória.

### `/planejamento/[id]` — o cenário

De cima pra baixo:

1. **Cabeçalho**: nome, período e o resumo — "Cabe em todos os 12 meses"
   ou "Fica negativo em 3 meses".
2. **Gráfico de 12 meses**: por mês, barra clara (sobra real) e barra cheia
   (sobra com simulação); negativos em vermelho. Mesmo estilo do gráfico
   "Projeção de sobra" do dashboard.
3. **Itens simulados**: tipo, descrição, valor e detalhe ("10x de R$ 250 no
   Nubank", "R$ 120/mês desde jan/2027", "termina em mai/2028"), mais os
   avisos dos casos de borda. Botão **Adicionar compra**; menu "⋯" com
   editar e excluir.
4. **Mês a mês**: sobra real, impacto, sobra com simulação e situação.
   Tocar num mês abre o detalhe dos itens que pesam nele. No celular, a
   tabela vira cartões empilhados.

Cenário de outro casal ou inexistente cai no `not-found` (a RLS devolve
vazio).

### Diálogo "Adicionar compra" / "Editar compra"

Escolhe o tipo primeiro; os campos mudam:

- **à vista**: descrição, valor, mês;
- **parcelada**: descrição, valor total, cartão (só ativos), parcelas, data
  da compra; prévia ao vivo "10x de R$ 250 · 1ª parcela na fatura de
  dez/2026", calculada pelo mesmo `cartao-calc`;
- **mensal**: descrição, valor por mês, mês de início, mês de fim
  (opcional).

Editar não deixa trocar o tipo; pra isso, exclui e cria outro.

### Implementação seguindo os padrões do app

- `src/app/(app)/planejamento/page.tsx`, `[id]/page.tsx` e `loading.tsx` em
  cada rota.
- Server actions em `src/app/(app)/planejamento/actions.ts`, validadas com
  `parse-form`; diálogos com `form-dialog` / `dialog-de-lista`, como em
  `compras-futuras`. Após salvar, `revalidatePath` da rota do cenário e da
  lista.
- Antes de escrever código, ler os guias de `node_modules/next/dist/docs/`
  que tocam rotas dinâmicas e server actions (aviso de `AGENTS.md`).
- Migration só aditiva: aplicada em produção pelo MCP do Supabase, com a
  versão reescrita pra `0019` em `schema_migrations` e `get_advisors` logo
  depois.
