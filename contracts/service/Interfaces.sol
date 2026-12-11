// SPDX-License-Identifier: LicenseRef-ChainIntegrate-All-Rights-Reserved
pragma solidity 0.8.28;

/// @notice What `VehicleRegistry` and `ServiceRegistry` read from the factory.
interface IServiceRegistryFactory {
    function isRegistry(address registry) external view returns (bool);

    function roleOf(address registry) external view returns (uint8);

    function isActive(address registry) external view returns (bool);

    function vehicleRegistry() external view returns (address);
}

/// @notice What a business register calls on the vehicle registry (dealers and manufacturers).
interface IVehicleRegistry {
    function issueVerified(
        bytes32 vehicleId,
        bytes32 contentHash,
        bytes calldata recordRef
    ) external returns (bytes32 tokenId);
}

/// @notice What the vehicle registry reads from a business register: its owner (who receives a verified
/// vehicle) and the factory that created it (which says whether it is active and its role).
interface IOwnedRegistry {
    function owner() external view returns (address);

    function factory() external view returns (address);
}

/// @notice What a register reads from its owner's account (a Universal Profile): LSP6 permissions and
/// its direct owner.
interface IOwnerAccount {
    function getData(bytes32 dataKey) external view returns (bytes memory);

    function owner() external view returns (address);
}
