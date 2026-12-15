# Ataque 1: controle de acesso ausente

Imagine um cofre de banco que tem uma placa escrita "Propriedade do João", mas a porta não tem fechadura. Qualquer pessoa que entrar na sala e apertar o botão "Sacar Tudo" leva o dinheiro, porque ninguém confere o documento de quem apertou o botão.
Esse texto é um guia prático de laboratório sobre a falha mais básica de segurança em contratos inteligentes: o Controle de Acesso Ausente (Missing Access Control).

1. O que é o problema?

Quando o contrato é criado, o programador anota na memória quem é o dono (owner). Porém, na hora de criar a função de sacar todo o dinheiro (withdrawAll), ele esqueceu de colocar uma trava perguntando: "Quem está pedindo esse saque é o dono?".
Como a função é pública (external), qualquer pessoa na internet pode apertar esse botão e o contrato obedece, transferindo todo o saldo (address(this).balance) para quem chamou (msg.sender).

2. Como o ataque acontece?

É o ataque mais simples que existe porque não exige nenhum código malicioso complexo:
1. O hacker (chamado de eve no exercício) olha o código público do contrato.
2. Ele vê o botão withdrawAll() aberto para qualquer um.
3. Ele conecta a carteira dele e chama essa função diretamente.
4. O contrato pega todo o dinheiro (no exemplo do teste, 20 ETH) e envia para a carteira do hacker.

3. Como o laboratório testa isso?

O texto mostra três formas de você mesmo praticar esse ataque no ambiente de estudos:
• No Foundry (automático): Você roda um comando (forge test) e o computador simula o hacker (eve) roubando os 20 ETH no contrato quebrado, e depois mostra o sistema bloqueando o roubo no contrato consertado.
• Na MetaMask (visual): Você abre sua carteira no navegador com uma conta comum, clica no botão de sacar e vê o saldo do cofre zerar.
• No Terminal (via script): Você roda um comando passando o endereço da sua carteira e o endereço do cofre, e o script faz o saque direto pela linha de comando.

4. Como consertar?

A solução é colocar um "segurança na porta". Em Solidity, usa-se um padrão famoso chamado onlyOwner (apenas o dono).
Antes de liberar o dinheiro, o onlyOwner faz uma comparação simples:
• Quem está pedindo agora (msg.sender) == Dono anotado (owner)?
• Se for sim: libera o saque.
• Se for não: cancela tudo na hora (Revert) e exibe um erro de "Conta não autorizada".

Resumo para fixar

• O erro: Anotar o nome do dono no sistema não serve de nada se as funções críticas (como sacar, pausar ou criar moedas) não conferirem o documento de quem está executando a ação.
• Regra de ouro: Em toda função aberta ao público, o auditor sempre pergunta: "Quem tem permissão para apertar este botão e onde o código está barrando os curiosos?"



# Ataque 3: Reentrância

Imagine um caixa eletrônico que primeiro entrega as notas de dinheiro na sua mão e só depois anota no sistema que o seu saldo zerou. Se você for rápido o suficiente para apertar "Sacar" de novo antes dele terminar a anotação, a máquina olha para a tela, vê que você ainda tem saldo e entrega mais dinheiro — repetindo isso até o caixa ficar vazio.
Esse é o ataque de Reentrância (Reentrancy), o bug mais famoso da história do Ethereum (responsável pelo roubo do The DAO em 2016).

1. O que acontece com o seu dinheiro (A sua anotação)

Sobre o ponto que você anotou no início: o atacante não desvia a sua transação no meio do caminho enquanto você deposita. O que acontece é que vocês dois colocam dinheiro no mesmo lugar (a pool de liquidez ou cofre).
1. Você (e outras pessoas) depositam ETH na pool confiando que o dinheiro está guardado lá.
2. O atacante deposita uma pequena quantia (ex: 1 ETH) na mesma pool para ganhar o direito de sacar.
3. Ele usa um "robô" (um contrato atacante) para pedir saque em loop infinito antes que o sistema atualize a ficha dele.
4. Como o saldo do atacante nunca zera durante o loop, ele drena o dinheiro que você e os outros usuários depositaram. Quando você for tentar sacar o seu dinheiro depois, o cofre estará vazio.

2. A Causa Raiz: A ordem errada das coisas

Para um contrato ser seguro, ele precisa seguir uma regra de ouro chamada CEI (Checks-Effects-Interactions):
1. Checks (Checar): O usuário tem saldo? (Sim, tem 1 ETH).
2. Effects (Atualizar): Zera o saldo do usuário no caderno (saldo = 0).
3. Interactions (Interagir): Envia o dinheiro para a carteira dele.
Onde está o bug no contrato vulnerável?
O programador inverteu os passos 2 e 3. Ele enviou o dinheiro antes de zerar o saldo.

3. Como o contrato atacante explora isso?

Uma carteira comum (como a sua MetaMask) apenas recebe o dinheiro e pronto. Mas um contrato inteligente atacante tem uma função secreta chamada receive() que dispara automaticamente no exato milissegundo em que o dinheiro cai na conta dele.
O passo a passo do roubo funciona como um efeito dominó:
1. A isca: O atacante deposita 1 ETH no cofre. O caderno do cofre anota: Atacante = 1 ETH.
2. O 1º pedido: O atacante chama a função withdraw() (sacar).
3. O envio prematuro: O cofre vê que ele tem 1 ETH e manda 1 ETH para o contrato atacante. (Nota: o cofre ainda não chegou na linha de código que zera o saldo).
4. O gatilho (receive): Assim que o 1 ETH bate no contrato atacante, a função receive() dele acorda e imediatamente chama withdraw() de novo.
5. O loop: O cofre pausa a primeira operação, olha no caderno e vê: "Opa, o atacante ainda tem 1 ETH!" — e manda mais 1 ETH (tirando do saldo que era seu e da Alice).
6. O esvaziamento: Esse ciclo (envia -> receive -> saca de novo) se repete várias vezes na mesma transação até o cofre secar ou atingir o limite configurado pelo hacker. Só no final de tudo é que o cofre finalmente executa a linha que zera o saldo, mas o dinheiro já sumiu.

4. Como consertar? (Duas travas)

O laboratório mostra como o arquivo ReentrancyVaultFixed.sol resolve o problema usando duas defesas combinadas:
• Trava 1 (Respeitar a ordem CEI): O código primeiro zera o saldo (balances[msg.sender] = 0) e só na linha seguinte envia o ETH. Se o atacante tentar pedir saque de novo no meio do processo, o sistema vê que o saldo já é 0 e bloqueia.
• Trava 2 (nonReentrant): É como trancar a porta do banheiro por dentro. Enquanto a função withdraw() estiver rodando, ninguém consegue entrar nela de novo até ela terminar completamente.


# Ataque 4: Overflow em unchecked

Imagine que você vai ao caixa de uma loja comprar 2 produtos que custam R$ 500.000 cada. A conta deveria dar R$ 1.000.000. Porém, a calculadora do caixa é velha e só mostra até 6 dígitos (vai até 999.999). Quando ela faz 2 x 500.000, o visor estoura e mostra 000.000. O caixa olha o visor, vê que você deve R$ 0, aceita seu pagamento de zero reais e te entrega os dois produtos de graça.
Esse material explica o Ataque 4: Overflow em unchecked aplicado a uma função de envio em lote (batchTransfer), exatamente como ocorreu no famoso roubo real da moeda BeautyChain (BEC) em 2018.

1. O que esse contrato faz?

O contrato UncheckedBatchToken permite enviar moedas (tokens) para várias pessoas de uma só vez usando a função batchTransfer(receivers, value):
• receivers: A lista de quem vai receber.
• value: Quanto cada pessoa vai receber.
Para saber se você tem saldo suficiente para fazer essa transferência, o contrato faz uma multiplicação:
total = quantidade_de_pessoas * valor_para_cada_uma

2. Onde está a falha?

Para economizar taxas de rede (gas), o programador colocou essa multiplicação dentro de um bloco unchecked, desligando o "fiscal" que avisa quando um número ultrapassa o limite da memória do computador (o teto de 2²⁵⁶ - 1).
Veja o truque matemático do hacker (que começa com saldo ZERO):
1. O pedido: O hacker manda enviar tokens para 2 carteiras dele mesmo (receivers.length = 2), colocando como valor exatamente a metade do limite máximo da memória (value = 2²⁵⁵).
2. O estouro: O contrato calcula 2 × 2²⁵⁵, que dá 2²⁵⁶. Como esse número passa em 1 unidade o teto da memória, o odômetro "vira" e o total vira 0.
3. O engano:
	• O contrato pergunta: "Você tem saldo maior ou igual a 0?" — Como o hacker tem 0, o sistema diz "Sim!".
	• O contrato desconta 0 do saldo do hacker.
	• Por fim, o contrato entrega 2²⁵⁵ tokens (um número absurdamente gigante) para cada uma das 2 carteiras.

3. Por que a minha carteira parece vazia depois do ataque?

O guia responde a uma dúvida muito comum de quem roda esse exercício no laboratório: "Eu ataquei, mas meu saldo de ETH na MetaMask continuou zerado!"
Isso acontece por três motivos simples:
• Nenhum ETH foi movido: O ataque não rouba ETH; ele apenas altera uma planilha interna dentro do contrato do token, escrevendo um número gigante ao lado do endereço das duas carteiras.
• Token invisível: Como esse token de laboratório é simplificado e não emite avisos padrão (eventos Transfer), a MetaMask não sabe que ele existe e não o mostra na lista visual. Você só vê o saldo se perguntar diretamente ao contrato via código (cast call).
• Como isso vira dinheiro de verdade na vida real? No laboratório, são apenas números sem valor. Mas se esse token estivesse listado em uma corretora descentralizada (como a Uniswap), o hacker iria lá e trocaria esses tokens falsos criados do nada por ETH ou Dólar (USDC) de outras pessoas, drenando o dinheiro real da corretora e derrubando o preço do token a zero.

4. Como consertar?

A solução exige alterar apenas uma linha: apagar a palavra unchecked.
Sem o unchecked, assim que o hacker tentar multiplicar 2 × 2²⁵⁵, o fiscal automático do Solidity percebe o estouro na hora e cancela a transação inteira (gerando o erro Panic 0x11).


# Ataque 5: Proxy não inicializado

Imagine que você comprou um cofre digital de última geração. O fabricante entrega o cofre na sua casa, mas por uma limitação técnica, a biometria do dono só pode ser cadastrada depois que o cofre já está ligado na tomada, apertando um botão na porta. Se você sair da sala por 10 segundos antes de cadastrar seu dedo, qualquer pessoa que entrar lá, apertar o botão e cadastrar a própria digital vira a dona legal do seu cofre e leva tudo o que está dentro.
Esse material explica o Ataque 5: Proxy não inicializado, uma falha clássica em contratos que podem ser atualizados (upgradeable).

1. Por que esse problema existe? (A separação Proxy x Lógica)

Contratos comuns são imutáveis: depois de publicados, nunca mudam. Para conseguir atualizar um sistema no futuro sem perder o dinheiro ou os dados dos usuários, os programadores dividem o projeto em dois contratos:
• O Proxy (O Cofre): Guarda o dinheiro (ETH) e os dados (quem é o dono). Ele nunca muda de endereço.
• A Lógica / Implementação (O Cérebro): Guarda apenas as regras e o código. Se precisar atualizar o sistema, o Proxy passa a apontar para um Cérebro novo.
O detalhe técnico: Por causa dessa divisão, o constructor (que normalmente define quem é o dono na hora da criação) não funciona direito no Proxy. Por isso, os programadores criam uma função comum chamada initialize() (inicializar) para registrar o dono logo após colocar o contrato no ar.

2. Onde está a falha?

O problema acontece quando o programador publica o contrato no ar (transação 1), deposita dinheiro nele, mas demora alguns segundos para chamar a função initialize() (transação 2).
Nesse intervalo de tempo, o cofre está no ar sem dono (owner == 0x0), e a função initialize() está aberta para qualquer um apertar.
O passo a passo do roubo:
1. O desenvolvedor coloca o Proxy no ar com 5 ETH, mas ainda não registrou seu nome como dono.
2. Robôs de hackers (bots que vigiam a rede 24h) veem o contrato novo sem dono.
3. O hacker chama initialize(endereco_do_hacker) milissegundos antes do desenvolvedor (front-running).
4. Como a função não tem trava, o contrato aceita: o hacker agora é o dono oficial.
5. Na sequência, o hacker chama a função sweep() (varrer/sacar tudo) e rouba os 5 ETH.

3. Como consertar? (As 3 travas de segurança)

O texto ensina que, para blindar um sistema assim na vida real, são necessárias três proteções:
1. Inicialização Atômica (Tudo junto): O Proxy deve ser criado e inicializado na mesma transação. Assim, não existe nenhum segundo de intervalo entre "nascer" e "ter um dono".
2. Trava de uso único (initializer): Colocar um bloqueio na função initialize() para que ela só funcione uma única vez na vida. Se alguém tentar chamar de novo para trocar o dono, o sistema bloqueia.
3. Trancar o Cérebro (_disableInitializers()): Além de proteger o Proxy (o cofre), o programador precisa trancar a função initialize dentro do contrato da Lógica (o cérebro) também. No famoso caso real da Parity Multisig (2017), um usuário virou dono do "cérebro" compartilhado e mandou autodestruí-lo, congelando mais de 500 mil ETH de centenas de carteiras para sempre.


# Ataque 6: Replay de assinatura

Imagine um cheque assinado que não tem data, nem número de série, nem o nome do banco — apenas escrito "Pague R$ 500 para o João" com a assinatura verdadeira do gerente. Você vai ao banco, o caixa confere a assinatura, vê que é real, te entrega os R$ 500 e devolve o cheque para você sem carimbar "PAGO". Você sai pela porta, entra na fila de novo e apresenta o mesmo cheque outras nove vezes, esvaziando o caixa.
Esse é o Ataque 6: Replay de Assinatura (Signature Replay).

1. Como funciona a assinatura nos contratos?

Para economizar taxas de rede, muitos projetos (como airdrops, pontes e saques) não registram quem tem direito a receber dinheiro diretamente na blockchain. Em vez disso, o servidor oficial do projeto (chamado de signer) gera um "vale-saque" digital assinado criptograficamente.
Quando você vai sacar, você entrega esse vale para o contrato inteligente. O contrato faz uma conta matemática (ecrecover) para conferir: "Essa assinatura veio mesmo do gerente oficial?". Se sim, ele libera o dinheiro.

2. Onde está a falha?

No contrato vulnerável do laboratório (SignatureReplayVault), o gerente assina um bilhete muito vago que contém apenas:
• Quem recebe (to)
• Quanto recebe (amount)
E o contrato comete dois erros graves:
1. Não marca o vale como usado: Depois de pagar, ele não anota em lugar nenhum que aquela assinatura já foi gasta.
2. Falta contexto no bilhete: Como a frase assinada é sempre "Pague 0,5 ETH para o Atacante", ela continua matematicamente válida para sempre.
O passo a passo do roubo:
1. O cofre tem 5 ETH. O gerente assina um único vale autorizando o atacante a sacar 0,5 ETH.
2. O atacante usa o vale uma vez e recebe 0,5 ETH (saque legítimo).
3. Como o bilhete continua válido, o atacante aperta o botão de enviar de novo com a mesma assinatura mais 9 vezes.
4. O contrato confere a assinatura, vê que é autêntica e paga mais 9 vezes — drenando todos os 5 ETH do cofre com apenas uma autorização de 0,5 ETH.

3. Os 3 tipos de Replay (Onde o cheque pode ser reutilizado)

O texto explica que um hacker pode reaproveitar a mesma assinatura em três lugares diferentes se o contrato não amarrar bem as informações:
• No mesmo contrato: Apresentar o mesmo vale várias vezes seguidas no mesmo cofre (o que o laboratório demonstra).
• Entre redes diferentes (Chains): Pegar uma assinatura válida de uma rede de testes (onde o dinheiro é de mentira) ou de outra blockchain (como Polygon) e usá-la na rede principal do Ethereum para sacar dinheiro real.
• Entre contratos iguais: Se uma empresa criar dois cofres com o mesmo código, o hacker usa o vale do Cofre A para sacar também no Cofre B.

4. Como consertar? (O "carimbo" no cheque)

Para tornar cada assinatura única e descartável, o contrato corrigido coloca 3 informações extras dentro do texto que será assinado e adiciona um contador:
1. nonce (Número de série): Um contador que começa em 0 e sobe (1, 2, 3...) a cada saque. O gerente assina "Vale #0: Pague 0,5 ETH". Quando você saca, o cofre muda o contador para #1. Se você tentar usar o vale #0 de novo, o cofre recusa porque agora ele só aceita o vale #1.
2. block.chainid (Nome da rede): Amarra a assinatura apenas àquela blockchain específica (ex: só vale na rede principal do Ethereum).
3. address(this) (Endereço do cofre): Amarra a assinatura apenas àquele contrato específico, impedindo uso em cópias.
(Dica extra do guia: na vida real, também se coloca um deadline — uma data de validade — para que o vale expire se não for usado em alguns minutos).


# Ataque 7: Inflação do primeiro depositor (vault de cotas / ERC-4626)


Imagine um fundo de investimento (cooperativa) que acabou de abrir e ainda está vazio. Você entra primeiro, compra 1 cota por R$ 1 e, logo em seguida, pega R$ 10.000 do seu bolso e joga direto dentro do cofre da cooperativa como uma "doação". Agora, aquele único recibo (1 cota) que está na sua mão dá direito a tirar R$ 10.001 do cofre.
Em seguida, chega um cliente honesto querendo investir R$ 10.000. O sistema calcula quantas cotas ele consegue comprar: R$ 10.000 dividido por R$ 10.001 = 0,999 cota. Como a calculadora do sistema não aceita números quebrados e arredonda sempre para baixo, ela entrega 0 cotas para o cliente, mas guarda os R$ 10.000 dele no cofre. Você, que é o único dono de cotas, vai lá e saca os R$ 20.001 inteiros — ficando com o seu dinheiro de volta mais os R$ 10.000 do cliente.
Esse é o Ataque 7: Inflação do primeiro depositor, uma falha matemática clássica em cofres de rendimento (Vaults ERC-4626) e protocolos de empréstimo recém-criados.

1. Onde está a falha?

O contrato vulnerável (MiniVaultVulnerable) comete dois erros que se combinam:
1. Conta o dinheiro "jogado por baixo da porta": Para saber quanto dinheiro tem no cofre, o contrato olha o saldo total dele (balanceOf(this)). Isso permite que o hacker mande tokens direto para o endereço do cofre (transfer) sem registrar um depósito oficial, inflando artificialmente o valor da cota.
2. Aceita entregar 0 cotas: Na linguagem Solidity, divisões de números inteiros sempre cortam as casas decimais (ex: 0,999 vira 0). O contrato aceita pegar o dinheiro da vítima e entregar zero cotas em troca, porque esqueceu de colocar uma trava exigindo que a pessoa receba pelo menos 1 cota (require(shares > 0)).

2. O passo a passo do roubo

Veja como a atacante (Eve) rouba 10.000 tokens da vítima sem precisar de nenhum código complexo:
1. A isca (Depósito mínimo): O cofre está vazio. Eve deposita apenas 1 unidade mínima (1 centavo/wei) e ganha 1 cota.
2. A inflação (Doação direta): Eve envia 10.000 tokens direto para o contrato do cofre. Agora o cofre tem 10.001 tokens, mas existe apenas 1 cota no mundo todo (a da Eve).
3. A armadilha (Depósito da vítima): A vítima deposita 10.000 tokens. O sistema faz a conta: 10.000 / 10.001 = 0,999 -> arredonda para 0 cotas. O dinheiro da vítima entra no cofre, mas ela sai de mãos vazias.
4. O saque total: Eve resgata sua única cota e leva 100% do cofre (20.001 tokens): os 10.000 dela + os 10.000 da vítima.
(Na vida real, robôs vigiam a rede: quando veem alguém tentando depositar num cofre novo, eles furam a fila com front-running, fazem os passos 1 e 2 milissegundos antes e roubam o depósito na hora).

3. Como consertar? (As 2 travas do MiniVaultFixed)

O contrato corrigido impede o golpe usando duas defesas combinadas:
• Trava 1 — Cotas e ativos virtuais ("Fantasmas"): O cofre já nasce fingindo que possui 1 milhão de cotas virtuais (1e6) que não pertencem a ninguém. Assim, se o hacker fizer uma "doação" de 10.000 tokens para tentar inflar o preço, esse dinheiro se divide entre o 1 milhão de cotas fantasmas. O hacker não consegue manipular o preço e, se tentar, acaba perdendo metade da própria doação para a vítima (no laboratório, Eve perde ~5.000 tokens).
• Trava 2 — Proibir depósito zerado (require(shares > 0)): Se o cálculo der 0 cotas, o contrato recusa o dinheiro e cancela a transação imediatamente, protegendo a vítima de entregar dinheiro sem receber recibo.



# Ataque 8: Sanduíche / slippage ignorado (MEV)


Imagine que você entra numa casa de câmbio para trocar reais por dólares. Antes de chegar ao guichê, um cambista ouve o seu pedido na fila, passa na sua frente oferecendo uma gorjeta ao caixa, compra quase todos os dólares da loja (fazendo o preço disparar), deixa você comprar seus dólares caríssimos logo depois e, no segundo seguinte, vende os dólares dele de volta para a loja aproveitando o preço alto que você ajudou a criar — embolsando a diferença.
Esse é o Ataque 8: Sanduíche / Slippage Ignorado (MEV). Ele se chama "sanduíche" porque o robô atacante coloca a sua transação exatamente no meio ("o recheio") entre duas transações dele ("as fatias de pão": uma compra antes e uma venda depois).

1. Onde está a falha?

Nas corretoras descentralizadas (DEXs como Uniswap), o preço das moedas muda automaticamente conforme a oferta e a procura dentro da pool (piscina de liquidez). Como o preço pode variar entre o clique do seu mouse e a confirmação na blockchain, você informa dois limites de segurança:
• amountOutMin (Slippage / Derrapagem): O mínimo de moedas que você aceita receber. Se o preço piorar muito, a troca deve ser cancelada.
• deadline (Prazo): O horário limite para a troca acontecer.
O bug: O contrato vulnerável (MiniSwapRouterVulnerable) recebe esses dois números, mas simplesmente os ignora — ele não verifica se o preço despencou nem se o prazo venceu.

2. O passo a passo do ataque (O Sanduíche)

Quando você envia uma troca, ela fica alguns segundos esperando numa "sala de espera pública" chamada mempool, onde robôs (bots de MEV) ficam espionando tudo.
Veja o que acontece com os números do laboratório:
1. Sua intenção: Você quer trocar 10.000 moedas A por moedas B. A cotação normal te daria ~9.066 B, e você avisa que aceita no mínimo 8.884 B.
2. Fatia 1 (Front-run — O robô fura a fila): O robô vê sua ordem, paga uma taxa de gás maior para passar na sua frente e compra 40.000 A em moedas B. Como ele esvaziou o estoque de B da loja, o preço de B dispara.
3. O Recheio (Sua troca): Agora é a sua vez. Como o contrato vulnerável ignorou seu limite mínimo (8.884 B), ele executa a troca no preço inflado e te entrega apenas ~4.752 B (quase metade do que você deveria receber!).
4. Fatia 2 (Back-run — O robô realiza o lucro): Imediatamente depois da sua compra, o robô vende todas as moedas B que ele comprou no passo 1. Ele sai com ~44.804 A — um lucro limpo de 4.804 moedas A que saíram diretamente do seu prejuízo.

3. Como consertar e se proteger?

O guia mostra como o contrato corrigido (MiniSwapRouter) e os usuários bloqueiam esse ataque:
• No código do contrato: Adicionar as duas travas obrigatórias antes de concluir qualquer troca:
	• require(block.timestamp <= deadline) (cancela se a ordem demorou demais).
	• require(amountOut >= amountOutMin) (cancela se você for receber menos que o mínimo combinado). Assim, quando o robô tenta inflar o preço, a sua troca é cancelada e o robô fica no prejuízo tendo que pagar taxas à toa.
• Na prática do usuário: Nunca deixar a tolerância de slippage muito alta (ou em 0) e usar RPCs privados (como Flashbots Protect ou MEV Blocker), que escondem a sua transação da "sala de espera pública" até ela ser confirmada.


# Ataque 9: Oráculo spot + flash loan


Imagine que você vai a uma loja de penhores deixar um relógio de prata como garantia para pegar um empréstimo em ouro. Antes de entrar na loja, você passa na casa de câmbio da esquina e despeja toneladas de ouro no mercado, fazendo o preço do ouro despencar temporariamente por 10 segundos. Você entra na loja de penhores, o gerente olha pela janela para a placa da casa de câmbio da esquina, acha que o ouro não vale quase nada hoje e te entrega uma barra gigante de ouro em troca do seu relógio de prata. Você sai, paga o caminhão de ouro que pegou emprestado para manipular a esquina e fica com o lucro da loja de penhores.
Esse é o Ataque 9: Oráculo Spot + Flash Loan, uma das combinações mais devastadoras do mundo DeFi (responsável por perdas milionárias como Harvest Finance e Mango Markets).

1. Os dois ingredientes do ataque

Para entender esse golpe, basta conhecer duas ferramentas da blockchain:
• Flash Loan (Empréstimo Relâmpago): Um empréstimo sem garantia onde você pega milhões de dólares emprestados, usa o dinheiro e devolve tudo dentro da mesma transação (em frações de segundo). Se no final da transação você não tiver o dinheiro para devolver, a blockchain cancela tudo como se nunca tivesse acontecido. Para o hacker, isso significa capital infinito a custo zero.
• Oráculo Spot (Preço ao vivo da esquina): Um contrato que descobre o preço de uma moeda olhando apenas para o saldo atual de uma única corretora (AMM). Se alguém faz uma compra ou venda gigantesca nessa corretora, esse preço muda na hora.

2. Onde está a falha?

O banco de empréstimos (LendingPoolVulnerable) precisa saber quanto vale a garantia (colateral) que você depositou antes de liberar um empréstimo.
O bug: Em vez de consultar uma fonte de preços confiável e global, o banco consulta o preço ao vivo (getSpotPrice) de uma única piscina de liquidez (AMM). Como esse preço pode ser manipulado em segundos com muito dinheiro, o hacker usa um Flash Loan para distorcer a cotação e enganar o banco.

3. O passo a passo do roubo (Tudo em 1 segundo)

Veja o que o contrato atacante (FlashLoanOracleAttacker) faz dentro de uma única transação usando os números do laboratório (onde 1 moeda A vale 1 moeda B):
1. Pega o empréstimo relâmpago: O hacker pega 20.000 moedas A emprestadas de graça via Flash Loan.
2. Manipula o mercado: Ele despeja essas 20.000 moedas A na corretora (AMM) trocando por moedas B. Ele recebe ~16.667 moedas B e, por causa desse despejo gigante, o preço da moeda A despenca naquela corretora (passa a valer apenas 0,69 B).
3. Deposita a garantia: O hacker vai ao banco de empréstimos e entrega as 16.667 moedas B como garantia.
4. Saca o empréstimo inflado: O banco olha para a corretora manipulada e pensa: "Nossa, a moeda A está super barata hoje! Com 16.667 B de garantia, esse cliente pode levar bastante A". O banco libera 24.000 moedas A de empréstimo.
5. Quita a dívida relâmpago: O hacker usa 20.000 moedas A para pagar o Flash Loan do passo 1.
6. Foge com o lucro: Sobram 4.000 moedas A limpas no bolso do hacker — sem ele ter usado nenhum centavo próprio. O hacker nunca mais volta para pagar o empréstimo, e o banco fica no prejuízo segurando as moedas B.

4. Como consertar?

O contrato corrigido (LendingPoolFixed) resolve o problema mudando de onde ele tira o preço:
• Usar Oráculos Descentralizados (ex: Chainlink, Pyth): Em vez de olhar para uma única corretora local manipulada, o banco consulta um oráculo externo que calcula a média de preços de dezenas de corretoras do mundo todo. Um Flash Loan não consegue mover o preço global.
• Usar TWAP (Preço Médio Ponderado pelo Tempo): Se precisar usar o preço da própria corretora, o contrato calcula a média dos últimos 30 minutos ou horas, e não o preço instantâneo daquele segundo. Isso torna o ataque inviável, pois o hacker teria que manter o preço manipulado por vários blocos seguidos, gastando muito mais dinheiro do que lucraria.


# Ataque 10: Liquidação abusiva (preço spot manipulável)


Imagine que você dá um apartamento que vale R$ 100 mil como garantia para pegar um empréstimo de R$ 70 mil no banco. A regra do banco diz: "Se o valor do seu apartamento cair e a sua dívida passar de 80% do valor dele, qualquer pessoa pode vir aqui, pagar a sua dívida ao banco e tomar o seu apartamento com desconto".
Seu apartamento está seguro. Porém, o banco tem um defeito: para saber quanto vale o seu apartamento, o gerente olha apenas para o preço do último anúncio publicado na internet. Um golpista cria um anúncio falso vendendo um apartamento igual ao seu por R$ 75 mil por cinco segundos. O gerente vê o anúncio, acha que seu apartamento desvalorizou, declara sua dívida atrasada e vende o seu apartamento de R$ 100 mil para o próprio golpista por R$ 70 mil (com um bônus de desconto).
Esse é o Ataque 10: Liquidação Abusiva (Abusive Liquidation). Ele é o "primo" do Ataque 9: em vez de inflar o preço para pegar um empréstimo falso, o hacker derruba o preço de propósito para tomar a garantia de um cliente honesto.

1. Como funciona a liquidação normal?

Nos protocolos de empréstimo (como Aave e Compound), não existe cobrança judicial. Se você deixar uma garantia (ex: moeda B) e pegar um empréstimo (ex: moeda A), o sistema vigia a proporção entre dívida e garantia:
• Saudável: Você deixou 10.000 B (que valem 10.000 A) e pegou 7.000 A emprestados. Sua dívida é 70% da garantia.
• Limite de risco (80%): Se o preço da moeda B cair de verdade no mercado e sua garantia passar a valer menos que ~8.750 A (fazendo a dívida passar de 80%), o sistema libera a liquidação: qualquer robô ("liquidante") pode pagar os 7.000 A da sua dívida ao banco e ficar com a sua garantia + 5% de prêmio (bônus) pelo serviço.

2. Onde está a falha?

O contrato vulnerável (MiniLend) tem dois problemas que facilitam o roubo:
1. Olha o preço ao vivo (SpotPriceSource): Ele mede o valor da sua garantia olhando apenas para uma única piscina de liquidez (AMM) naquele exato segundo.
2. Liquida 100% de uma vez (Close factor = 100%): Permite que o liquidante tome praticamente toda a sua garantia numa única tacada.

3. O passo a passo do roubo

Veja como a atacante (Eve) toma o seu dinheiro sem você ter feito nada de errado:
1. Sua posição segura: Você deposita 10.000 B e pega 7.000 A emprestados (dívida em 70%, totalmente saudável).
2. A manipulação: Eve vai até a corretora (pool) e despeja 15.000 moedas B de uma vez. Esse despejo derruba temporariamente o preço de B naquela pool de 1,00 para 0,76 A.
3. A falsa insolvência: O contrato de empréstimo olha para a pool manipulada e calcula: "10.000 B × 0,76 = 7.600 A. A dívida do cliente é 7.000 A, o que dá 93%! Ele quebrou!".
4. O confisco: Imediatamente, Eve chama a função liquidate(), paga os seus 7.000 A de dívida ao protocolo e leva ~9.716 B da sua garantia (que no mundo real continuam valendo 9.716 A!). Você fica sem sua garantia e perde ~2.716 A de patrimônio do nada, que viram lucro direto para Eve.

4. Como consertar? (As 2 travas do MiniLend corrigido)

O protocolo corrigido protege os usuários honestos combinando duas regras:
• Trava 1 — Preço por TWAP (Média de tempo): Em vez de olhar o preço instantâneo daquele segundo, o contrato usa a média dos últimos minutos/horas (TwapPriceSource) ou um oráculo externo (como Chainlink). Como a manipulação da Eve durou apenas uma transação, a média mal se mexe, sua posição continua saudável em 70% e a tentativa de liquidação é bloqueada (posicao saudavel).
• Trava 2 — Close Factor de 50%: Mesmo quando alguém realmente precisa ser liquidado, o sistema só permite liquidar no máximo metade (50%) da dívida por vez, evitando que o cliente perca tudo de uma só vez por uma oscilação brusca.


# Ataque 11: Governança por flash loan (voto sem snapshot)


Imagine uma assembleia de condomínio onde o peso do seu voto é medido pela quantidade de dinheiro que você tem na mão no exato segundo em que levanta o braço. Um golpista entra na sala, pega R$ 10 milhões emprestados de um agiota por apenas 5 segundos, levanta o braço e vota sozinho para transferir todo o caixa do prédio para a própria conta bancária. A proposta é aprovada na hora, o dinheiro cai na conta dele, ele devolve os R$ 10 milhões ao agiota e vai embora sem ter gasto um centavo do próprio bolso.
Esse é o Ataque 11: Governança por Flash Loan (Voto sem Snapshot), o golpe exato que drenou US$ 182 milhões do protocolo Beanstalk em 2022.

1. Como funciona a governança (DAO) e onde está a falha?

Nos projetos descentralizados (DAOs), não existe um presidente. As decisões — como mandar dinheiro do cofre comunitário (Tesouro) para alguém — são decididas por votação usando tokens de governança (aqui chamados de GOV). Quanto mais tokens você tem, mais peso tem o seu voto.
O bug: No contrato vulnerável (SnapshotlessGovernor), quando você aperta o botão "Votar", o sistema olha para o seu saldo naquele exato momento (token.balanceOf(msg.sender)). Como um Flash Loan permite alugar milhões de tokens por uma fração de segundo (dentro da mesma transação), qualquer pessoa pode "alugar" a maioria absoluta dos votos, aprovar o roubo do cofre e devolver os tokens logo em seguida.

2. O passo a passo do roubo

Veja como o contrato atacante (GovFlashAttacker) esvazia o cofre de 2 ETH começando com 0 tokens GOV:
1. Cria a proposta: O atacante (com 0 GOV) cria uma proposta pública dizendo: "Enviar os 2 ETH do tesouro para o contrato do atacante". Para aprovar, a regra exige 600 votos (quórum).
2. Aluga os votos (Flash Loan): O atacante dispara o ataque. Primeiro, ele pega 1.000 GOV emprestados de graça por uma transação.
3. Vota e aprova: Ainda com os 1.000 GOV emprestados na mão, ele vota na própria proposta. O sistema vê 1.000 >= 600 e aprova na hora.
4. Executa o saque: Na mesma transação, ele manda executar a proposta aprovada, e o contrato transfere os 2 ETH do tesouro para ele.
5. Devolve o empréstimo: Ele devolve os 1.000 GOV ao credor. O credor não perde nada, o atacante sai com 2 ETH limpos sem ter gasto capital próprio, e a comunidade fica sem dinheiro.

3. Como consertar? (As 3 travas de segurança)

O guia mostra como o contrato corrigido (SnapshotGovernorFixed) e as boas práticas bloqueiam esse golpe:
• Trava 1 — Snapshot ("Foto" do passado via getPastVotes): Em vez de olhar quantos tokens você tem agora, o sistema tira uma "foto" dos saldos de todo mundo no bloco em que a proposta foi criada (p.snapshot). Se você pegar tokens emprestados depois disso para votar, seu peso de voto na foto continua sendo 0, e a votação falha por falta de quórum.
• Trava 2 — Atraso de votação (votingDelay): A votação só abre pelo menos 1 bloco depois que a proposta foi criada, impedindo que alguém crie a proposta e vote nela na mesma transação.
• Trava 3 — Timelock (Cofre com atraso de dias): Mesmo depois que uma proposta é aprovada, o sistema obriga a esperar alguns dias antes de o dinheiro sair do tesouro. Isso dá tempo para a comunidade perceber uma proposta maliciosa e cancelar ou resgatar seus fundos.


# Ataque 12: Reentrância somente-leitura


Imagine um caixa de banco que primeiro entrega o dinheiro do seu saque em espécie na sua mão e só depois rasga o seu cheque no sistema. No exato milissegundo em que o dinheiro está na sua mão e o cheque ainda não foi rasgado, o painel eletrônico do banco fica maluco: o dinheiro já saiu do cofre, mas o sistema ainda acha que o cheque existe. Um segundo banco (que confia cegamente nesse painel para calcular o preço das cotas) olha para a tela, acha que as cotas desvalorizaram pela metade e confisca a garantia de um cliente honesto antes que o caixa termine de rasgar o cheque.
Esse é o Ataque 12: Reentrância Somente-Leitura (Read-Only Reentrancy), uma variação sofisticada que engana até contratos protegidos contra reentrância comum.

1. Por que esse ataque é tão traiçoeiro?

Na reentrância comum (Ataque 3), o hacker tenta chamar a mesma função de saque (withdraw) duas vezes seguidas. Para evitar isso, os programadores usam uma trava chamada nonReentrant (que tranca a porta enquanto o saque acontece).
Porém, essa trava não bloqueia funções de consulta (view) — aquelas funções que apenas "leem" um número na tela sem alterar nada, como a função price() (que informa o preço da cota). O atacante não tenta sacar duas vezes da piscina; em vez disso, no meio do saque, ele corre para outro contrato (um banco de empréstimos) e manda esse segundo contrato ler o preço quebrado da piscina.

2. Onde está a falha?

O problema nasce da interação entre dois contratos:
1. A Piscina (SharePool): Calcula o preço de cada cota dividindo o dinheiro no cofre pelo número de cotas (saldo / totalShares). Na hora de sacar (withdraw), ela envia o ETH antes de apagar as cotas do usuário (quebrando a regra Checks-Effects-Interactions).
2. O Banco (ShareLender): Usa a função price() da piscina para saber quanto vale a garantia dos clientes.

3. O passo a passo do roubo

Veja como a atacante (Eve) faz uma vítima saudável ser liquidada injustamente:
1. Situação inicial: A vítima tem 1 cota (que vale 1 ETH) como garantia e uma dívida de 0,8 ETH. Está tudo saudável (1 ETH >= 0,8 ETH).
2. A entrada da atacante: Eve deposita 1 ETH na piscina e ganha 1 cota. Agora a piscina tem 2 ETH e 2 cotas (preço = 2 / 2 = 1 ETH).
3. O saque em câmera lenta: Eve pede para sacar seu 1 ETH. A piscina envia o 1 ETH para o contrato da Eve antes de queimar a cota dela.
4. O "congelamento" no receive(): Assim que o 1 ETH cai no contrato da Eve, o código malicioso dela pausa tudo e calcula o estado atual da piscina:
	• O saldo da piscina já caiu para 1 ETH (porque o dinheiro da Eve acabou de sair).
	• Mas o total de cotas ainda marca 2 cotas (porque a linha de apagar ainda não rodou).
	• Logo, se alguém perguntar o preço agora (price()), a piscina responde: 1 ETH / 2 cotas = 0,5 ETH!
5. O golpe no banco: Ainda dentro dessa pausa, Eve manda o banco liquidar a vítima. O banco consulta o preço falso (0,5 ETH), acha que a garantia da vítima caiu para 0,5 ETH (menor que a dívida de 0,8 ETH) e liquida a vítima imediatamente.
6. O fim da transação: O saque da Eve termina, a cota dela é queimada, o preço volta para 1 ETH, mas o estrago já está feito e a vítima perdeu sua garantia.

4. Como consertar? (As 2 travas do SharePoolFixed)

O contrato corrigido resolve o bug garantindo que ninguém consiga ler um preço "pela metade":
• Trava 1 — Respeitar a ordem CEI: Atualizar o saldo e queimar as cotas (shares -= amount e totalShares -= amount) antes de enviar o ETH. Assim, no momento em que o dinheiro sai, os números já estão batendo perfeitamente.
• Trava 2 — Trava de Leitura (require(!locked) na função price): Enquanto o saque estiver em andamento (locked = true), a função price() fica proibida de responder. Se qualquer contrato externo tentar consultar o preço no meio de uma operação, a transação cancela na hora ("pool em operacao").