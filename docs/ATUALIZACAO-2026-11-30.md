# Atualização geral — 30/11/2026

## Escopo e plano

Manutenção incremental solicitada: dependências atuais, migração compatível do
SDK MCP, reconciliação do plugin ChatGPT instalado com o código versionado,
empacotamento seguro e análise geral. Preservar os bancos pessoais e as quatro
disciplinas. Não inclui atualização jurídica das fontes coletadas em 30/09/2026.

- [x] Atualizar bibliotecas e lockfiles; validar stdio, HTTP e recursos MCP Apps.
- [x] Versionar o importador e o acervo oficial curado já existentes no plugin 1.1.0.
- [x] Corrigir distribuição de histórico pessoal e restringir o HTTP ao computador local.
- [x] Gerar pacotes, testar instalação em diretórios temporários e registrar limites.

## Base verificada

Commit `1be590df9a190fa8a8abd9a70ca928c3816f3cf5`, igual ao `main` remoto
consultado. Trabalho em `codex/atualizacao-geral`, worktree isolado. O checkout
original contém `pmal/` com dados pessoais e seis bundles com diferenças de
finais de linha; permanecerá preservado.

Antes das alterações: 31 testes Python, 25 testes MCP e typecheck aprovados.
`npm audit`: 13 pacotes vulneráveis (1 crítico, 5 altos, 7 moderados).

## Constatações iniciais

- Repositório ChatGPT 1.0.0 está atrás do pacote instalado 1.1.0, que inclui
  importador com integridade, catálogo, textos oficiais e regras offline.
- `ui/` contém apenas bundles; faltam fontes e configuração para recompilação.
- Build ChatGPT pode copiar histórico do banco pessoal; build Desktop empacota a
  raiz com regras de exclusão que não protegem todos os diretórios pessoais.
- HTTP escuta em todas as interfaces com CORS irrestrito.
- Não foi localizado o plugin PMAL na descoberta de plugins editáveis da conta;
  gerar os pacotes locais e distinguir isso de publicar/instalar remotamente.

## Dependências e versões

| Componente | Antes | Depois |
| --- | --- | --- |
| Motor/MCP/Codex/Desktop | 0.3.1 | 0.4.0 |
| ChatGPT (fonte no repositório) | 1.0.0 | 1.2.0, incorporando a edição instalada 1.1.0 |
| MCP Apps | 1.7.5 | 2.0.4 |
| SDK MCP | monolítico 1.30.0 | core/client/server 2.4.0, adaptador Node 2.1.2 |
| Zod | 4.5.4 | 4.6.7 |
| Vitest | 5.0.0 | 5.1.2 |
| Tipos Node | 26.4.1 | 26.6.11 |
| TypeScript | 7.0.2 | 7.0.2, já era a versão atual |
| pytest | 9.1.1 no lock | 9.2.0 |
| pytest-cov | 7.1.0 | 7.1.0, já era a versão atual |
| coverage | 7.16.0 | 7.18.0 |

Transientes Python também atualizados no lockfile. pypdf 7.2.0 está no grupo
opcional `pdf`; o builder deixou de instalar pacotes automaticamente.
O motor de estudo continua sem dependências externas de produção.

A migração segue o [guia oficial MCP Apps 2](https://github.com/modelcontextprotocol/ext-apps/blob/main/docs/migrate-to-2.md).
Os bundles históricos da interface permanecem com suas bibliotecas embutidas;
essa migração atualiza o servidor, sem reescrever bundles gerados.

## Achados corrigidos

1. **Distribuição de dados pessoais:** agora a cópia SQLite usa backup consistente,
   limpa sessões, respostas, revisões, exemplares e seus eventos, conversas, recibos,
   trabalhos e questões pessoais. `VACUUM` elimina os resíduos do arquivo. A
   regressão cobre eventos de exemplares tanto em questão oficial quanto inédita;
   a revisão independente detectou essa referência adicional e o caso foi corrigido.
2. **Acervo ausente no checkout:** catálogo, textos, recortes e importador da edição
   instalada 1.1.0 foram incorporados ao Git, com hashes, datas e notas preservados.
   Não houve nova coleta jurídica. São 4.133 trechos normativos, além das fontes
   institucionais sobre Alagoas. Importação repetida não duplica os trechos.
3. **HTTP exposto:** bind em `127.0.0.1`, validação de Host/Origin e CORS restrito.
   O shutdown aguarda o fechamento dos workers antes da limpeza dos arquivos.
4. **Persistência sem seed:** `PMAL_DATA_DIR` agora é respeitado mesmo sem banco
   pré-gerado; atualização não sobrescreve banco existente.
5. **Build Desktop:** staging com lista explícita de diretórios, só dependências
   de produção e timestamps válidos no ZIP; não empacota a raiz do checkout nem
   substitui suas dependências locais. O wrapper Bash continua disponível.
6. **Build ChatGPT:** acervo oficial por padrão, rejeição de pacote sem normas,
   tamanho das partes validado, proibição de material didático pessoal e regras
   offline com notas de curadoria. Bancos e PDFs adicionais continuam opcionais.
7. **Integração e CI:** launcher Codex usa `${PLUGIN_ROOT}`; manifests sincronizados.
   CI usa actions atuais e matriz Windows/Linux, Python 3.12/3.14 e Node 22/24/26,
   além de auditoria, build e smoke dos pacotes. A matriz remota ainda não executou.

## Validação local

- Baseline: 31 testes Python e 25 MCP aprovados.
- Estado final: **40 testes Python e 27 testes MCP aprovados**, sem falhas.
- Testes adicionais: corpus presente/idempotente, seed sem dados pessoais,
  fonte preservada, rejeição de origem=destino e partes inválidas, Host/Origin,
  loopback e diretório de dados sem seed.
- Typecheck e build TypeScript aprovados; `npm audit` passou de 13 para **zero**
  vulnerabilidades na árvore do projeto, incluindo dependências de desenvolvimento.
- `npm outdated` e `uv tree --outdated` sem atualizações pendentes nas versões
  estáveis consultadas. `uv lock --check` e compilação dos scripts Python aprovados.
- ZIP ChatGPT 1.2.0: integridade SQLite e chaves estrangeiras; ausência de histórico;
  init, fontes, consulta de artigo, evidência de geração, encerramento, exportação
  e restauração do progresso aprovados em diretórios temporários.
- MCPB 0.4.0: manifesto aprovado pelo validador oficial `@anthropic-ai/mcpb@2.1.2`;
  stdio, versão, descoberta de ferramentas, abertura lógica do painel, recurso UI
  e dashboard com acervo aprovados a partir da extensão extraída.
- A ferramenta oficial MCPB foi executada de forma temporária; não foi incorporada
  às dependências do projeto devido às dependências antigas do próprio CLI.

## Instalação local e artefatos

`codex plugin add treinador-pmal-oficial@personal --json` instalou **0.4.0**.
`codex plugin list --marketplace personal --json` confirmou instalada e habilitada.
O smoke passou também usando o caminho do cache instalado, com banco temporário.
O servidor já carregado nesta conversa pode continuar na versão anterior até
o host recarregar a integração; não foi usado como evidência da versão nova.

- Fonte local: `~/.agents/plugins/plugins/treinador-pmal-oficial-0.4.0`.
- Cache criado pelo CLI: `~/.codex/plugins/cache/personal/treinador-pmal-oficial/0.4.0`.
- Marketplace pessoal recebeu apenas a correção do caminho da fonte desse plugin.
  O caminho anterior apontava para diretório inexistente. Backup preservado em
  `dist/install-backups/marketplace-before-0.4.0.json`.
- Pacotes: `dist/treinador-pmal-oficial-0.4.0.mcpb` e
  `clients/chatgpt/dist/treinador-pmal-chatgpt-1.2.0.zip`.

## Pendências e limites

- **Interface:** recuperar as fontes originais e o build de `ui/` antes de afirmar
  atualização das bibliotecas embutidas, ou fazer alterações visuais sustentáveis.
  A compatibilidade de protocolo não substitui validação visual no cliente.
- **Acervo jurídico:** a fotografia de 30/09/2026 e seus conflitos permanecem
  explícitos. Esta manutenção não certifica vigência em 30/11/2026 nem cobertura
  jurídica integral do edital. Atualizar fontes requer uma revisão própria.
- **Distribuição remota:** o plugin ChatGPT não apareceu no catálogo de plugins
  editáveis da conta consultada. O ZIP foi preparado e testado localmente;
  publicação/instalação nesse cliente não foi simulada.
- **CI:** configuração atualizada, execução remota não verificada.

Prioridade seguinte: recuperar o fonte da UI e validar o ciclo visual completo
no cliente escolhido, mantendo a atualização jurídica como frente separada.
