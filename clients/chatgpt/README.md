# Plugin do ChatGPT

Plugin instalável por upload (ChatGPT → Plugins → Adicionar → enviar `.zip`), isolado da versão Claude/Codex (`skills/`, `.codex-plugin/`, `manifest.json`, `mcp/`). Não usa servidor MCP: o motor Python roda no ambiente de execução do ChatGPT.

## Conteúdo do pacote

```
plugin.json
skills/treinador-pmal-chatgpt/
  SKILL.md                 instruções (autossuficientes)
  agents/openai.yaml
  scripts/pmal.py          ponte com o motor
  runtime/                 copiado de runtime/ no build: src, config, questões revisadas
  runtime/corpus/acervo/acervo-NNN.db  acervo de leis compactado em partes de até 4 MB (remontado no init)
```

## Gerar o .zip

```bash
python clients/chatgpt/build_plugin.py --leis "C:/Users/.../Desktop/PMAL" --seed "C:/Users/.../Desktop/PMAL/pmal-study.db"
```

- Sem argumentos, o build inclui o acervo oficial curado do repositório, o motor e as questões revisadas. O acervo corresponde às fontes de 30/09/2026, com notas sobre conflitos e trechos excluídos; não certifica vigência posterior.
- `--leis`: pasta com PDFs oficiais adicionais (sem subpastas). Execute com `uv run --project runtime --group pdf python clients/chatgpt/build_plugin.py --leis PASTA`. O build não instala bibliotecas por conta própria. O tópico decorre do número da lei no nome; CPM e CPPM precisam de `DEL1001`/`DEL1002`.
- `--seed`: banco local adicional. A cópia distribuída preserva fontes públicas e remove textos didáticos, sessões, tentativas, revisões, exemplares, conversas e questões pessoais. O banco original não é alterado. A opção antiga `--manter-didatico` é rejeitada.
- O build falha se não houver norma oficial disponível. A consulta `fontes` preserva as datas e notas de curadoria; estudar não exige instalar bibliotecas, navegar nem chamar MCP.
- O build lista PDFs sem tópico reconhecido e tópicos do edital sem norma; limite de 100 MB. O acervo é compactado e dividido em partes (`--parte-mb`, padrão 4) e os textos saem com quebras de linha LF.
- Saída: `clients/chatgpt/dist/treinador-pmal-chatgpt-<versão>.zip`. Para atualizar, suba a `version` em `plugin.json` e use "Enviar nova versão".

## Uso

- Requer execução de código (modo Work/agente).
- O ambiente do ChatGPT é temporário: ao final da sessão, a skill entrega `pmal-progresso-*.db`. Anexe-o na conversa seguinte para manter histórico e revisões.
