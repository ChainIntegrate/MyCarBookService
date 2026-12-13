// SPDX-License-Identifier: LicenseRef-ChainIntegrate-All-Rights-Reserved
pragma solidity 0.8.28;

/// @dev Test only: the parts of a Universal Profile the operator page uses: LSP0's interface id, ERC725Y
/// data written by the profile itself (as a profile's own `setDataBatch` through its Key Manager).
contract MockProfileData {
    mapping(bytes32 => bytes) private _data;

    function getData(bytes32 key) external view returns (bytes memory) {
        return _data[key];
    }

    function setDataBatch(bytes32[] calldata keys, bytes[] calldata values) external {
        require(msg.sender == address(this), "only the profile itself");
        require(keys.length == values.length, "length");
        for (uint256 i; i < keys.length; ++i) _data[keys[i]] = values[i];
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == 0x01ffc9a7 || interfaceId == 0x24871b3d;
    }

    receive() external payable {}
}
