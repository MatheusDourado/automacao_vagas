# ADR 0001 — fundação offline TypeScript

Data: 03/12/2026. Status: adotado para o primeiro incremento. Fonte: RFC-001 v2, autorização para continuar no notebook e autorização explícita de dependências locais nesta sessão.

## Contexto

O destino é o Mac, mas o checkout e as ferramentas disponíveis estão no Windows. O RFC propõe Node 22; Node 24.18.0 e pnpm 12.8.1 já estão instalados. Node 24 está em LTS conforme o [calendário oficial](https://nodejs.org/en/about/previous-releases). Nenhuma atualização global é necessária.

## Decisão

Usar Node >=24.18.0 <25, pnpm 12.8.1, TypeScript 7.0.2, Zod 4.6.7, Vitest 5.1.2, Biome 2.6.9, Drizzle 0.45.4 e better-sqlite3 13.2.0. Dependências diretas fixadas; resolução reproduzível em pnpm-lock.yaml. Biome 2.6.10 foi descartado por ser mais recente que a janela de confiança do pnpm; nenhuma exceção de idade permanece. Scripts de instalação autorizados somente para a versão fixada de better-sqlite3.

Workspace contém apenas contracts e db. Os pacotes exportam fontes TypeScript e usam importações .ts; testes concorrentes executam o mesmo código via remoção nativa de tipos do Node 24. Ainda não há pacote distribuído nem build de aplicação.

Banco SQLite com WAL, foreign_keys e busy_timeout de 5 s. SQL versionado é a fonte das migrações; definições Drizzle tipam as consultas. O leitor público readMigrationFiles fornece SQL/hash/journal. Uma transação SQLite immediate protege a consulta ao histórico e a aplicação das migrações; o migrador síncrono padrão consulta o histórico antes de BEGIN e não oferece essa garantia de abertura concorrente.

IDs de entidades são fornecidos pelo chamador. O ID de evento é applicationId:version, sem gerador ou pacote de IDs neste recorte. Datas de entrada precisam ser UTC ISO, com até três casas decimais; persistência normaliza para milissegundos.

## Consequências

Instalação restrita ao workspace; store/cache em .local. No Mac, reinstalar a partir do lockfile usando o mesmo pnpm e Node compatível, sem copiar node_modules ou binários do Windows. launchd, Keychain, worker, executor, scoring, notificações e conclusão/retry de tarefas ficam para incrementos próprios.

A fila implementa enqueue, deduplicação e aquisição com lease/retomada; não é um consumidor completo. A máquina de estados cobre apenas o recorte inicial do plano. Testes locais não comprovam os CA-01 a CA-10 nem execução no Mac.

## Alternativas rejeitadas

- Instalar Node 22 globalmente: não é necessário para provar o recorte no runtime LTS existente.
- Trocar SQLite por banco remoto ou adicionar Redis: contraria o escopo local e adiciona serviços.
- Criar todos os pacotes do RFC agora: não possuem consumidor neste incremento.
- Usar timestamps com precisão arbitrária: a conversão nativa perderia precisão e poderia antecipar tarefas.
