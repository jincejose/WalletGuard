// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @notice Non-custodial, caller-owned spender preferences for WalletGuard.
/// @dev A preference is an on-chain risk signal. It does not change ERC-20 allowances.
contract WalletGuardRegistry {
    error ZeroSpender();

    mapping(address owner => mapping(address spender => bool)) private blocked;

    event SpenderBlockUpdated(address indexed owner, address indexed spender, bool isBlocked);

    function setSpenderBlocked(address spender, bool isBlocked) external {
        if (spender == address(0)) revert ZeroSpender();
        blocked[msg.sender][spender] = isBlocked;
        emit SpenderBlockUpdated(msg.sender, spender, isBlocked);
    }

    function isSpenderBlocked(address owner, address spender) external view returns (bool) {
        return blocked[owner][spender];
    }
}
