// SPDX-License-Identifier: LicenseRef-ChainIntegrate-All-Rights-Reserved
pragma solidity 0.8.28;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @dev Test only: an account with an LSP1 receiver that, when notified of a token movement, runs one
/// call set beforehand (to try re-entering the token contract during a transfer or a mint). It can also
/// own a business register: `key` signs for it (ERC-1271) and is its direct owner (an administrator).
contract ReentrantHolder {
    address public key;
    address public hookTarget;
    bytes public hookData;
    bool public hookDone;
    bool public hookOk;
    bytes public hookResult;

    function call(address target, bytes calldata data) external returns (bytes memory) {
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        return ret;
    }

    function setKey(address key_) external {
        key = key_;
    }

    function owner() external view returns (address) {
        return key;
    }

    function isValidSignature(bytes32 hash, bytes memory signature) external view returns (bytes4) {
        return ECDSA.recover(hash, signature) == key ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }

    function setHook(address target, bytes calldata data) external {
        hookTarget = target;
        hookData = data;
        hookDone = false;
    }

    function universalReceiver(bytes32, bytes calldata) external payable returns (bytes memory) {
        if (hookTarget != address(0) && !hookDone) {
            hookDone = true;
            (hookOk, hookResult) = hookTarget.call(hookData);
        }
        return "";
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == 0x01ffc9a7 || interfaceId == 0x6bb56a14;
    }
}
