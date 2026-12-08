// SPDX-License-Identifier: LicenseRef-ChainIntegrate-All-Rights-Reserved
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ServiceRegistry} from "./ServiceRegistry.sol";
import {ServiceRoles} from "./ServiceRoles.sol";

/// @title ServiceRegistryFactory
/// @notice Creates one `ServiceRegistry` per business (the "MyCarBook Service authorization",
/// docs/DESIGN.md §3) as an EIP-1167 clone of a single implementation, with the business's role and the
/// date its authorization runs until. The factory's owner (ChainIntegrate) creates registers after the
/// business's activation request and moves that date at each renewal; it has no rights inside a register.
/// Past the date a register is inactive by itself: it records no new service, issues no vehicle, and the
/// relayer and the backend stop serving it. What it recorded stays (docs/DESIGN.md §11.4).
contract ServiceRegistryFactory is Ownable {
    /// @notice The register implementation every clone delegates to.
    address public immutable implementation;

    /// @notice The vehicle registry registers issue vehicles to (set once, after both are deployed).
    address public vehicleRegistry;

    /// @notice True for every register this factory created.
    mapping(address => bool) public isRegistry;
    /// @notice The role written at creation (`ServiceRoles`).
    mapping(address => uint8) public roleOf;
    /// @notice Version of this factory and of its registers (the catalog, the relayer and the pages accept
    /// only the current one).
    uint256 public constant VERSION = 1;

    /// @notice End of the register's authorization (renewed by ChainIntegrate); inactive from then on.
    mapping(address => uint64) public activeUntil;

    address[] private _registries;

    event RegistryCreated(
        address indexed registry,
        address indexed owner,
        uint8 indexed role,
        string name,
        uint64 activeUntil
    );
    event ActiveUntilSet(address indexed registry, uint64 activeUntil);
    event VehicleRegistrySet(address indexed vehicleRegistry);

    error InvalidOwner();
    error InvalidRole(uint8 role);
    error UnknownRegistry(address registry);
    error InvalidActiveUntil(uint64 activeUntil);
    error VehicleRegistryAlreadySet();
    error InvalidVehicleRegistry();
    error RenounceDisabled();

    constructor(address initialOwner) {
        implementation = address(new ServiceRegistry());
        _transferOwnership(initialOwner);
    }

    /// @notice Sets the vehicle registry, once.
    function setVehicleRegistry(address registry_) external onlyOwner {
        if (vehicleRegistry != address(0)) revert VehicleRegistryAlreadySet();
        if (registry_ == address(0) || registry_.code.length == 0) revert InvalidVehicleRegistry();
        vehicleRegistry = registry_;
        emit VehicleRegistrySet(registry_);
    }

    /// @notice Creates a register owned by `registryOwner` (the business's account), at
    /// `predictRegistryAddress(salt)`, with no data (the owner makes its data key at the first sign-in),
    /// authorized until `activeUntil_`.
    function createRegistry(
        bytes32 salt,
        address registryOwner,
        uint8 role,
        string calldata name,
        string calldata symbol,
        uint64 activeUntil_
    ) external onlyOwner returns (address registry) {
        if (registryOwner == address(0)) revert InvalidOwner();
        if (!ServiceRoles.isValid(role)) revert InvalidRole(role);
        if (activeUntil_ <= block.timestamp) revert InvalidActiveUntil(activeUntil_);
        registry = Clones.cloneDeterministic(implementation, salt);
        ServiceRegistry(payable(registry)).initialize(name, symbol, registryOwner, role);
        isRegistry[registry] = true;
        roleOf[registry] = role;
        activeUntil[registry] = activeUntil_;
        _registries.push(registry);
        emit RegistryCreated(registry, registryOwner, role, name, activeUntil_);
    }

    /// @notice Renews (a later date) or ends (a date in the past, e.g. now) a register's authorization.
    function setActiveUntil(address registry, uint64 activeUntil_) external onlyOwner {
        if (!isRegistry[registry]) revert UnknownRegistry(registry);
        activeUntil[registry] = activeUntil_;
        emit ActiveUntilSet(registry, activeUntil_);
    }

    /// @notice A register of this factory whose authorization has not ended.
    function isActive(address registry) external view returns (bool) {
        return isRegistry[registry] && block.timestamp < activeUntil[registry];
    }

    function predictRegistryAddress(bytes32 salt) external view returns (address) {
        return Clones.predictDeterministicAddress(implementation, salt);
    }

    function registryCount() external view returns (uint256) {
        return _registries.length;
    }

    /// @notice Registers in creation order, `count` from `start`.
    function registries(uint256 start, uint256 count) external view returns (address[] memory list) {
        uint256 total = _registries.length;
        if (start >= total) return new address[](0);
        uint256 end = start + count > total ? total : start + count;
        list = new address[](end - start);
        for (uint256 i = start; i < end; ++i) {
            list[i - start] = _registries[i];
        }
    }

    /// @notice Disabled: a factory without an owner could never create or suspend registers.
    function renounceOwnership() public view override onlyOwner {
        revert RenounceDisabled();
    }
}
