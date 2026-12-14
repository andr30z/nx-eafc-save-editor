# Editor de saves do EA SPORTS FC

O editor detecta as edições de EA SPORTS FC instaladas no Nintendo Switch pelo nome do jogo, sem uma lista fixa de anos. Se houver mais de uma edição com saves no perfil escolhido, selecione o jogo desejado na lista.

**Somente o EA SPORTS FC 27 foi testado**, com saves reais exportados do Switch e testes de leitura, edição e reversão em memória. A compatibilidade com outras edições, inclusive lançamentos futuros, pressupõe que elas mantenham o formato e a organização dos campos do FC 27. A validação no console ainda está pendente.

Copie o NRO para `sdmc:/switch/nx-eafc-saveeditor/`, feche o jogo e abra o editor pelo Homebrew Menu em modo aplicativo no Atmosphère.

Escolha o perfil e abra o save pelo título. Em **Editar save**, pressione A no campo, digite no teclado do Switch e aceite. Selecione **Revisar alterações** para conferir os textos antigos e novos. Y grava e B volta. O editor hexadecimal continua disponível em **Avançado**.

## Campos reconhecidos

O editor identifica o formato da carreira pelas seções do slot e pelos registros dentro do bloco Zstandard. L e R mudam de página na lista de campos. Selecione um campo com A, digite o novo valor e use **Revisar alterações** no início da lista.

- **Atleta** — dinheiro disponível, data de nascimento, nome abreviado, primeiro nome e sobrenome. Os dois últimos precisam manter seu comprimento original em bytes porque também aparecem em registros de comprimento variável. O editor sincroniza as cópias identificadas do nome completo.
- **29 qualidades individuais** — cada campo altera uma única nota de 1 a 99. Nove nomes foram identificados por valores únicos. Os outros vinte aparecem como “provisório” porque os dois saves têm notas repetidas e a correspondência entre nome e posição foi inferida.
- **Finta e perna ruim** — campos individuais de 1 a 5 estrelas. O editor localiza o atleta na tabela de jogadores e atualiza o checksum da tabela ao gravar.
- **Temporada (contador experimental)** — inteiro de 0 a 15 encontrado no registro do atleta. O valor lido nas duas amostras foi 10. A relação com a aposentadoria aguarda confirmação no jogo.

Ao salvar mudanças na carreira, o editor recomprime o bloco, descomprime para verificar o resultado e preserva o tamanho reservado no slot. Os testes em memória exercitam as duas amostras com `npm test`. A aceitação pelo jogo ainda depende de teste no console.

O modo guiado copia os três arquivos do slot para `sdmc:/switch/nx-eafc-saveeditor/backups/<id-do-save>/<instante>/<pasta-do-slot>/` e verifica a cópia antes de gravar. Para restaurar, substitua a pasta correspondente em uma exportação do mesmo perfil pela cópia e restaure a exportação com seu gerenciador de saves. O modo avançado faz backup apenas do arquivo editado.

## Compilar

Com Node.js 22.20 ou posterior, execute `npm ci` e `npm run build`. O build verifica os tipos em modo estrito antes de empacotar. Para executar apenas a checagem de TypeScript, use `npm run typecheck`. O NRO autônomo é gerado na raiz do projeto. A pasta pessoal Andrezito não faz parte do pacote.





