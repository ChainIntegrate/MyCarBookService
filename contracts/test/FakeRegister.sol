// SPDX-License-Identifier: LicenseRef-ChainIntegrate-All-Rights-Reserved
pragma solidity 0.8.28;

import {IVehicleRegistry} from "../service/Interfaces.sol";

/// @dev Test only: a contract that claims to be a register of a real factory, to try issuing vehicles.
contract FakeRegister {
    address public immutable factory;
    address public immutable vehicles;

    constructor(address factory_, address vehicles_) {
        factory = factory_;
        vehicles = vehicles_;
    }

    function owner() external view returns (address) {
        return address(this);
    }

    function issue(bytes32 vehicleId, bytes32 contentHash, bytes calldata recordRef) external returns (bytes32) {
        return IVehicleRegistry(vehicles).issueVerified(vehicleId, contentHash, recordRef);
    }
}
