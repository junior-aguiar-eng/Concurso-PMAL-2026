# Treinador PMAL Oficial

Treino Cebraspe, questões inéditas fundamentadas no acervo, correção e revisão
espaçada para Oficial da PMAL. Restrito a Direito Penal Militar, Direito
Processual Penal Militar, Legislação PMAL e Conhecimentos de Alagoas.

Motor Python/SQLite sem dependências de produção. Codex e Claude Desktop usam
MCP e painel interativo; o [plugin ChatGPT](clients/chatgpt/README.md) executa o
motor diretamente e funciona com as fontes embutidas, sem consultas externas.

## Versões e requisitos

- Motor, MCP, Codex e Claude Desktop: **0.4.0**. Plugin ChatGPT: **1.2.0**.
- Node.js **22+**; Python **3.12+** ou uv.
- MCP SDK **2.4**, adaptador Node **2.1.2**, MCP Apps **2.0.4**, Zod **4.6.7**.
- O acervo oficial curado contém 4.133 trechos normativos e fontes sobre Alagoas,
  coletadas em **30/09/2026**. A atualização do software não certifica alterações
  legislativas posteriores. Notas de conflito e recortes excluídos permanecem
  em `runtime/corpus/offline/`.

## Desenvolvimento e validação

```sh
npm ci --prefix mcp
uv sync --project runtime --locked
uv run --project runtime --locked pytest runtime/tests
npm run typecheck --prefix mcp
npm run build --prefix mcp
npm test --prefix mcp
npm audit --prefix mcp
```

Os lockfiles fixam a resolução de dependências. O grupo opcional `pdf` fornece
pypdf para quem quiser indexar PDFs adicionais; não é necessário para estudar.

## Pacotes

```sh
python scripts/build_desktop_extension.py
python clients/chatgpt/build_plugin.py
python scripts/verify_packages.py --chatgpt clients/chatgpt/dist/treinador-pmal-chatgpt-1.2.0.zip --desktop dist/treinador-pmal-oficial-0.4.0.mcpb
```

O primeiro comando requer as dependências de desenvolvimento do MCP instaladas.
A extensão sai em `dist/`; o ZIP ChatGPT em `clients/chatgpt/dist/`. Ambos são
montados em staging temporário, com acervo oficial e sem histórico pessoal.
Para fontes públicas adicionais, os builders aceitam `--seed BANCO`; filtram
uma cópia consistente, preservando o banco original.

Instalação e configuração: [Claude Desktop](docs/CLAUDE_DESKTOP.md). O plugin
Codex usa `.codex-plugin/plugin.json` e o launcher portátil `.mcp.json`.
HTTP é opcional, escuta apenas em `127.0.0.1` e rejeita Host/Origin externos.

## Limites conhecidos

`ui/` contém apenas os bundles históricos. Faltam o código-fonte e o build da
interface, portanto suas bibliotecas internas não foram recompiladas nesta
atualização. Os testes verificam os recursos MCP e o lançamento do painel;
renderização e interação visual precisam de validação no cliente.

Análise e evidências desta manutenção: [atualização de 30/11/2026](docs/ATUALIZACAO-2026-11-30.md).
