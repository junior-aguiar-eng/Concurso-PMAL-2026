# Uso no Claude Desktop

## Requisitos

- **Python 3.12+** (recomendado; o núcleo não tem dependências externas) **ou** [uv](https://docs.astral.sh/uv/).
- Opcional, só para indexar PDFs novos: `pdftotext` (Poppler) no PATH.
- Node.js não é necessário: o Claude Desktop traz o seu.

## Instalação (extensão `.mcpb`)

1. Instale as dependências com `npm ci --prefix mcp` e gere o pacote com
   `python scripts/build_desktop_extension.py`. O acervo oficial curado acompanha
   o repositório; um banco público adicional pode ser passado por `--seed`.
2. Claude Desktop → **Configurações → Extensões** → arraste
   `dist/treinador-pmal-oficial-0.4.0.mcpb`.
3. Preencha:
   - **Python 3.12+**: caminho do executável (`where python` no Windows). Se vazio, usa o uv.
   - **Pasta de dados**: padrão `~/.pmal-study`. Recebe uma cópia do banco-semente na primeira execução e guarda seu histórico; sobrevive a atualizações da extensão.
   - **Pasta dos PDFs** (opcional): usada por “Atualizar acervo” para indexar PDFs novos ou alterados.

> O builder usa uma lista explícita de arquivos em staging temporário. Não
> inclui a pasta pessoal `pmal/`, testes, dependências de desenvolvimento nem
> histórico do banco fornecido por `--seed`. O acervo incluído mantém a data de
> 30/09/2026 e não representa atualização jurídica posterior.

## Uso

- Menu **+ → Treinador PMAL Oficial**: *Estudar por tempo*, *Revisar pendências*, *Diagnóstico*, *Simulado misto*, *Estudar no chat (sem painel)* e *Painel de desempenho*.
- O padrão é o **ambiente de estudo interativo** (`pmal_open_study_panel`): o ciclo questão → C/E + confiança → correção acontece no painel. Pedidos do painel (gerar questão inédita, dissecar dúvida) chegam ao Claude como identificadores de trabalho, processados por `pmal_claim_host_job`. Cada pedido de geração prepara um **lote** (padrão: 5 questões, ajustável por `PMAL_GENERATION_BATCH_SIZE`, de 1 a 10): o Claude produz todas no mesmo turno e o painel serve as demais sem nova mensagem.
- Se o painel não aparecer, use *Estudar no chat*: o Claude conduz pelo fluxo textual, gerando questões inéditas a partir das evidências do acervo e congelando-as antes de apresentar.
- As regras de condução vão nas instruções do servidor; o Desktop não depende da pasta `skills/`.

## Organização da pasta dos PDFs

A classificação usa o caminho do arquivo:

| Onde colocar | Classificação |
|---|---|
| `Legislação Oficial/` (íntegra da lei, ex.: `Lei 8.072-1990 - Hediondos.pdf`) | cópia oficial; tópico pelo número da lei |
| `CPM - DEL1001Compilado.pdf`, `CPPM - DEL1002Compilado.pdf` | cópia oficial; tópico pela faixa de artigos |
| `CPM/`, `CPPM/`, `Legislação PMAL/`, `Conhecimentos AL/` | material didático da disciplina |
| Outras pastas sem disciplina reconhecível | indexadas, mas **excluídas** das evidências |

Material didático exige confirmação em fonte oficial antes de fundamentar questão; cópia oficial dispensa.
Atualizar o acervo com uma pasta que não contém os PDFs antigos não apaga o que já foi indexado.

## Versão compartilhável

O build padrão já gera uma versão compartilhável com o acervo oficial e sem
histórico. Para aproveitar fontes públicas de um banco pessoal, use:

```bash
python scripts/build_desktop_extension.py --seed pmal-study.db
```

Materiais didáticos ficam apenas como referência de página (sem texto). Quem tiver o PDF original o reindexa em “Atualizar acervo”.

## Configuração manual (alternativa)

`claude_desktop_config.json` (Windows: `%APPDATA%\Claude\`; macOS: `~/Library/Application Support/Claude/`):

```json
{
  "mcpServers": {
    "treinador-pmal-oficial": {
      "command": "node",
      "args": ["C:\\CAMINHO\\Concurso-PMAL-2026\\mcp\\dist\\index.js", "--transport", "stdio"],
      "env": {
        "PMAL_PYTHON": "C:\\CAMINHO\\python.exe",
        "PMAL_DATA_DIR": "C:\\Users\\SEU_USUARIO\\.pmal-study"
      }
    }
  }
}
```

Sem banco-semente, o motor inicializa as questões revisadas e o acervo oficial
curado. `PMAL_DATA_DIR` é respeitado também nessa instalação.

## Variáveis de ambiente

| Variável | Efeito |
|---|---|
| `PMAL_PYTHON` | Executa o worker direto com esse Python (dispensa o uv). |
| `PMAL_UV` | Caminho absoluto do uv, quando `PMAL_PYTHON` não é usado. |
| `PMAL_DATA_DIR` | Pasta do banco (padrão `~/.codex/state/treinador-pmal-oficial`, compatível com o Codex). |
| `PMAL_DATABASE` | Caminho explícito do banco (dispensa a cópia do banco-semente). |
| `PMAL_SOURCE_ROOT` | Pasta dos PDFs para “Atualizar acervo”. |
| `PMAL_PROJECT_ROOT` | Pasta `runtime/` (padrão: a que acompanha o servidor). |
| `PMAL_TIMEOUT_MS` | Limite por chamada ao worker (padrão 30000). |

## Problemas comuns

- **“Executável uv não encontrado”**: o Desktop não herda o PATH; informe o caminho do Python.
- **Painel não aparece**: use o prompt *Estudar no chat*.
- **Logs**: Windows `%APPDATA%\Claude\logs\mcp-server-treinador-pmal-oficial.log`; macOS `~/Library/Logs/Claude/`.
