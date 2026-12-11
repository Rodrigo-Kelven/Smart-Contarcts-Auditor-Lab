// Catalogo FICTICIO. Precos em LTA (token do laboratorio), inteiros.
export const restaurants = [
  { id: 'r1', name: 'Pizzaria Bit', dishes: [
    { id: 'd1', name: 'Pizza Margherita', price: 30 },
    { id: 'd2', name: 'Pizza Calabresa', price: 34 },
  ] },
  { id: 'r2', name: 'Sushi Nonce', dishes: [
    { id: 'd3', name: 'Combo Sushi 12 pecas', price: 48 },
    { id: 'd4', name: 'Temaki Salmao', price: 22 },
  ] },
  { id: 'r3', name: 'Burger Gas', dishes: [
    { id: 'd5', name: 'Hamburguer Duplo', price: 28 },
    { id: 'd6', name: 'Batata Frita', price: 12 },
  ] },
];
export const dishes = restaurants.flatMap((r) => r.dishes.map((d) => ({ ...d, restaurant: r.name })));
