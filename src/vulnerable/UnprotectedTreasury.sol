// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title UnprotectedTreasury (VULNERÁVEL)
/// @notice Tesouraria que deveria só poder ser esvaziada pelo dono.
/// @dev BUG: controle de acesso ausente. `owner` é setado no construtor, mas
///      `withdrawAll` esqueceu de checar `msg.sender == owner` -- qualquer
///      endereço pode chamar e drenar o contrato. Esse é o tipo de bug mais
///      comum em auditorias: uma função sensível sem modifier nenhum
///      (equivalente ao que aconteceu, numa variação, no hack do Parity
///      Multisig em 2017).
contract UnprotectedTreasury {
    address public owner;

    event Deposited(address indexed from, uint256 amount);
    event WithdrawnAll(address indexed to, uint256 amount);

    constructor() payable {
        owner = msg.sender;
    }

    function deposit() external payable {
        emit Deposited(msg.sender, msg.value);
    }

    // BUG: não há checagem de msg.sender == owner, qualquer um pode drenar o contrato
    // qualquer um pode chamar
    function withdrawAll() external { 
        // pega o endereco do contrato e o saldo total dele
        uint256 amount = address(this).balance; 
        // basicamente Pega o endereço de quem executou a função (msg.sender "que é o contarto")
        // e o converte para o tipo payable (pagável)
        // autorizando a receber 
        (bool success,) = payable(msg.sender).call{value: amount}("");
        require(success, "transferencia falhou");
        emit WithdrawnAll(msg.sender, amount);
    }

    receive() external payable {}
}
