// Catalogo FICTICIO. Precos em WETH (token do laboratorio), inteiros. Os ids d1..d6 sao usados
// pelos testes e pelos bots: nao renumerar. `hue` (0-360) colore a marca do restaurante.
export const categories = [
  { id: 'pizza', name: 'Pizza', emoji: '🍕' },
  { id: 'japonesa', name: 'Japonesa', emoji: '🍣' },
  { id: 'lanches', name: 'Lanches', emoji: '🍔' },
  { id: 'doces', name: 'Doces', emoji: '🍰' },
  { id: 'saudavel', name: 'Saudável', emoji: '🥗' },
  { id: 'bebidas', name: 'Bebidas', emoji: '🥤' },
];

export const restaurants = [
  { id: 'r1', name: 'Pizzaria Bit', category: 'pizza', hue: 8, rating: 4.8, eta: '30-40 min', tagline: 'Massa de fermentação lenta, blocos confirmados no forno.', dishes: [
    { id: 'd1', name: 'Pizza Margherita', price: 30, emoji: '🍕', desc: 'Molho de tomate, mussarela e manjericão fresco.' },
    { id: 'd2', name: 'Pizza Calabresa', price: 34, emoji: '🍕', desc: 'Calabresa fatiada, cebola roxa e azeitonas.' },
    { id: 'd7', name: 'Pizza Quatro Queijos', price: 38, emoji: '🧀', desc: 'Mussarela, provolone, parmesão e gorgonzola.' },
    { id: 'd8', name: 'Calzone de Frango', price: 26, emoji: '🥟', desc: 'Frango desfiado com catupiry, assado na hora.' },
  ] },
  { id: 'r2', name: 'Sushi Nonce', category: 'japonesa', hue: 195, rating: 4.9, eta: '40-55 min', tagline: 'Peixe fresco, hash difícil de adivinhar.', dishes: [
    { id: 'd3', name: 'Combo Sushi 12 peças', price: 48, emoji: '🍣', desc: 'Doze peças variadas de sushi e sashimi.' },
    { id: 'd4', name: 'Temaki Salmão', price: 22, emoji: '🍙', desc: 'Cone de alga com salmão, cream cheese e cebolinha.' },
    { id: 'd9', name: 'Yakisoba', price: 29, emoji: '🍜', desc: 'Macarrão salteado com legumes e carne.' },
    { id: 'd10', name: 'Gyoza (6 un.)', price: 18, emoji: '🥟', desc: 'Pastéis japoneses grelhados de porco.' },
  ] },
  { id: 'r3', name: 'Burger Gas', category: 'lanches', hue: 32, rating: 4.6, eta: '20-30 min', tagline: 'Hambúrgueres com taxa de gás baixa.', dishes: [
    { id: 'd5', name: 'Hambúrguer Duplo', price: 28, emoji: '🍔', desc: 'Dois burgers, queijo cheddar, picles e molho da casa.' },
    { id: 'd6', name: 'Batata Frita', price: 12, emoji: '🍟', desc: 'Porção crocante com sal e alecrim.' },
    { id: 'd11', name: 'Hot Dog Completo', price: 16, emoji: '🌭', desc: 'Salsicha, purê, vinagrete, batata palha e milho.' },
    { id: 'd12', name: 'Onion Rings', price: 14, emoji: '🧅', desc: 'Anéis de cebola empanados e fritos.' },
  ] },
  { id: 'r4', name: 'Doce Merkle', category: 'doces', hue: 320, rating: 4.7, eta: '25-35 min', tagline: 'Sobremesas em árvore: cada fatia prova a anterior.', dishes: [
    { id: 'd13', name: 'Brownie com Sorvete', price: 19, emoji: '🍫', desc: 'Brownie quente de chocolate belga com sorvete de creme.' },
    { id: 'd14', name: 'Cheesecake de Frutas Vermelhas', price: 21, emoji: '🍰', desc: 'Base crocante e calda de frutas vermelhas.' },
    { id: 'd15', name: 'Churros (6 un.)', price: 15, emoji: '🥖', desc: 'Recheados com doce de leite, passados no açúcar e canela.' },
  ] },
  { id: 'r5', name: 'Verde Validador', category: 'saudavel', hue: 128, rating: 4.5, eta: '15-25 min', tagline: 'Saladas e bowls: leve como um nó de consenso.', dishes: [
    { id: 'd16', name: 'Salada Caesar', price: 24, emoji: '🥗', desc: 'Alface americana, frango grelhado, croutons e parmesão.' },
    { id: 'd17', name: 'Bowl de Açaí', price: 20, emoji: '🫐', desc: 'Açaí com banana, granola e mel.' },
    { id: 'd18', name: 'Wrap Vegano', price: 23, emoji: '🌯', desc: 'Tortilla integral com homus, legumes grelhados e rúcula.' },
  ] },
  { id: 'r6', name: 'Bar do Mempool', category: 'bebidas', hue: 265, rating: 4.4, eta: '10-20 min', tagline: 'Bebidas geladas esperando na fila para serem incluídas.', dishes: [
    { id: 'd19', name: 'Suco de Laranja 500 ml', price: 9, emoji: '🍊', desc: 'Espremido na hora, sem açúcar.' },
    { id: 'd20', name: 'Limonada Suíça', price: 10, emoji: '🍋', desc: 'Limão batido com leite condensado e gelo.' },
    { id: 'd21', name: 'Refrigerante Lata', price: 6, emoji: '🥤', desc: 'Cola, guaraná ou limão, sempre gelado.' },
    { id: 'd22', name: 'Milkshake de Morango', price: 17, emoji: '🍓', desc: 'Sorvete batido com calda e chantilly.' },
  ] },
];

export const dishes = restaurants.flatMap((r) => r.dishes.map((d) => ({ ...d, restaurant: r.name, restaurantId: r.id, category: r.category, hue: r.hue })));
