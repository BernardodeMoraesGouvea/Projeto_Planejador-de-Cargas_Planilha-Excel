Um painel simples para organizar produtos, configurar o caminhão e acompanhar peso e volume sem dor de cabeça — feito só com HTML, CSS e JavaScript puro, sem servidor ou dependências.

## Como usar
Extraia a pasta e abra o index.html no navegador.

Cadastre ou ajuste produtos e a capacidade do veículo; tudo fica salvo no navegador.

Para carregar data/base.csv automaticamente, use um servidor local (como o Live Server). Se abrir direto pelo arquivo, o app usa os dados iniciais embutidos.

## O que dá para fazer
Produtos e veículo: adicionar, editar, excluir, ajustar quantidades com + e − e definir limites de peso e volume.

Ocupação ao vivo: totais, percentuais, saldo restante e alertas quando está perto ou acima do limite.

Simulador: calcula quantas unidades extras cabem considerando peso e volume juntos.

CSV: importar, exportar e, em navegadores compatíveis (em localhost ou HTTPS), vincular um arquivo para salvar direto.

## Arquivos principais
index.html — tela e modais

styles.css — visual responsivo (celular, tablet e desktop)

app.js — cálculos, simulador, localStorage e CSV

data/base.csv — base inicial

assets/favicon.svg — ícone

## Cuidados rápidos
Seus dados ficam só no navegador (sem nuvem nem sincronização entre aparelhos). Exporte o CSV de tempos em tempos para ter backup.

Use os números como apoio e confira o veículo e a carga na prática.