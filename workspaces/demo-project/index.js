const { getAllUsers } = require('./user');

function add(a, b) {
  return a + b;
}

function multiply(a, b) {
  return a * b;
}

function divide(a, b) {
  return a / b;
}

console.log(add(10, 20));
console.log(getAllUsers());// Manual change for stale hash test
