// SPDX-License-Identifier: LicenseRef-ChainIntegrate-All-Rights-Reserved
pragma solidity 0.8.28;

import {
    LSP8IdentifiableDigitalAssetInitAbstract
} from "@lukso/lsp8-contracts/contracts/LSP8IdentifiableDigitalAssetInitAbstract.sol";
import {_LSP8_TOKENID_FORMAT_UNIQUE_ID} from "@lukso/lsp8-contracts/contracts/LSP8Constants.sol";
import {_LSP4_TOKEN_TYPE_NFT} from "@lukso/lsp4-contracts/contracts/LSP4Constants.sol";
import {
    EIP712Upgradeable
} from "@openzeppelin/contracts-upgradeable/utils/cryptography/EIP712Upgradeable.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IServiceRegistryFactory, IVehicleRegistry, IOwnerAccount} from "./Interfaces.sol";

/// @title ServiceRegistry
/// @notice One business's register of professional records (docs/DESIGN.md §4.4, §6.3, §11): one LSP8
/// token per record (a service, an inspection, a repair), held by the business and not transferable — its
/// professional receipt. The history follows the car through the opaque `vehicleId`, not the token.
///
/// Built on GasTrace's version 2 registry (gas-cylinder-registry), with its review's contract points:
/// - The contract never sees a VIN, a plate, a mileage or a category: a record carries the `vehicleId`
///   (computed off-chain by ChainIntegrate's service), a commitment `keccak256(km, salt)`, the fingerprint
///   of the encrypted content and a reference to it on IPFS.
/// - Every write is an EIP-712 signature with `{ nonce, validFrom, deadline }` (at most 7 days), so the
///   relayer pays the gas; unsent signatures can be cancelled (G-07).
/// - The owner's signatures, every one of them, must come from an **administrator** key of the owner's
///   account (EDITPERMISSIONS in its LSP6 permissions), not from any SIGN key (A01); the direct owner paths
///   are closed. Operators (staff phones, the business's software) sign records for the business.
/// - An operator writes new records only; a correction of an earlier record is the owner's (A06).
/// - No new record once the factory's authorization has ended (docs/DESIGN.md §11.4); what was recorded
///   stays, and record keys can still be handed to vehicles' holders.
/// - Ownership moves after a 3-day wait, cancellable, announced by an event the relayer alerts on.
///
/// Deployed as EIP-1167 clones by `ServiceRegistryFactory`; not upgradeable.
contract ServiceRegistry is LSP8IdentifiableDigitalAssetInitAbstract, EIP712Upgradeable {
    // ---------------------------------------------------------------------------------------------------
    // Constants
    // ---------------------------------------------------------------------------------------------------

    uint256 public constant VERSION = 1;

    /// @notice Longest validity of a signature (`deadline - validFrom`).
    uint256 public constant MAX_VALIDITY = 7 days;
    /// @notice How far ahead of the chain's clock `validFrom` may be.
    uint256 public constant MAX_CLOCK_SKEW = 1 hours;
    /// @notice Wait before a new owner may accept the register.
    uint256 public constant OWNERSHIP_DELAY = 3 days;
    /// @notice How far in the future a service date may be (clocks, time zones).
    uint256 public constant FUTURE_DATE_TOLERANCE = 1 days;

    /// @notice LSP6 `AddressPermissions:Permissions:<address>` prefix, and EDITPERMISSIONS.
    bytes10 public constant PERMISSIONS_PREFIX = 0x4b80742de2bf82acb363;
    uint256 public constant ADMIN_PERMISSION = 0x4;

    /// @notice Per-record data key of the reference to the encrypted content on IPFS.
    bytes32 public constant RECORD_CONTENT_KEY = keccak256("MCBRecordContent");
    /// @notice Per-record data key of the record key wrapped for the vehicle's current holder (§5.3).
    bytes32 public constant RECORD_KEY_WRAP_KEY = keccak256("MCBRecordKeyWrap");

    bytes32 public constant RECORD_SERVICE_TYPEHASH =
        keccak256(
            "RecordService(address signer,bytes32 payloadHash,uint256 nonce,uint256 validFrom,uint256 deadline)"
        );
    bytes32 public constant SHARE_RECORD_KEY_TYPEHASH =
        keccak256(
            "ShareRecordKey(address signer,bytes32 recordId,bytes32 wrapHash,uint256 nonce,uint256 validFrom,uint256 deadline)"
        );
    bytes32 public constant ISSUE_VEHICLE_TYPEHASH =
        keccak256(
            "IssueVehicle(address signer,bytes32 vehicleId,bytes32 contentHash,bytes32 recordRefHash,uint256 nonce,uint256 validFrom,uint256 deadline)"
        );
    bytes32 public constant SET_OPERATOR_TYPEHASH =
        keccak256("SetOperator(address operator,bool enabled,uint256 nonce,uint256 validFrom,uint256 deadline)");
    bytes32 public constant SET_DATA_TYPEHASH =
        keccak256(
            "SetData(bytes32[] dataKeys,bytes32 dataValuesHash,uint256 nonce,uint256 validFrom,uint256 deadline)"
        );
    bytes32 public constant TRANSFER_OWNERSHIP_TYPEHASH =
        keccak256("TransferOwnership(address newOwner,uint256 nonce,uint256 validFrom,uint256 deadline)");
    bytes32 public constant CANCEL_OWNERSHIP_TRANSFER_TYPEHASH =
        keccak256("CancelOwnershipTransfer(address pendingOwner,uint256 nonce,uint256 validFrom,uint256 deadline)");
    bytes32 public constant ACCEPT_OWNERSHIP_TYPEHASH =
        keccak256("AcceptOwnership(address newOwner,uint256 nonce,uint256 validFrom,uint256 deadline)");
    bytes32 public constant CANCEL_NONCES_TYPEHASH =
        keccak256("CancelNonces(address signer,uint256[] nonces,uint256 nonce,uint256 validFrom,uint256 deadline)");

    // ---------------------------------------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------------------------------------

    /// @notice The validity and the replay protection every signature carries.
    struct Validity {
        uint256 nonce;
        uint256 validFrom;
        uint256 deadline;
    }

    /// @notice What a record says. `corrects` is an earlier record of this register it replaces (owner
    /// only), or zero.
    struct RecordPayload {
        bytes32 recordId;
        bytes32 vehicleId;
        uint64 serviceDate;
        bytes32 kmCommitment;
        bytes32 contentHash;
        bytes contentRef;
        bytes32 corrects;
    }

    struct Record {
        bytes32 vehicleId;
        uint64 serviceDate;
        uint64 recordedAt;
        address signer;
        bytes32 kmCommitment;
        bytes32 contentHash;
        bytes32 corrects;
    }

    // ---------------------------------------------------------------------------------------------------
    // Storage
    // ---------------------------------------------------------------------------------------------------

    /// @notice The factory that created this register.
    address public factory;
    /// @notice The role written by the factory at creation (`ServiceRoles`).
    uint8 public role;
    /// @notice The account that may accept ownership once `ownershipTransferReadyAt`, or zero.
    address public pendingOwner;
    /// @notice When the pending ownership transfer may be accepted (zero when none).
    uint256 public ownershipTransferReadyAt;
    /// @notice Number of operators currently authorized.
    uint256 public operatorCount;

    mapping(address => bool) private _registryOperators;
    /// @dev signer => word index => bitmap of used or cancelled nonces (unordered nonces).
    mapping(address => mapping(uint256 => uint256)) private _nonceBitmap;
    mapping(bytes32 => Record) private _records;
    /// @dev Set only while `syncHolders` moves tokens.
    bool private _syncing;

    // ---------------------------------------------------------------------------------------------------
    // Events and errors
    // ---------------------------------------------------------------------------------------------------

    event ServiceRecorded(
        bytes32 indexed recordId,
        bytes32 indexed vehicleId,
        address indexed signer,
        uint64 serviceDate,
        bytes32 kmCommitment,
        bytes32 contentHash,
        bytes32 corrects,
        bytes contentRef
    );
    event RecordKeyShared(bytes32 indexed recordId, address indexed signer, bytes wrap);
    event VehicleIssued(bytes32 indexed vehicleId, bytes32 indexed vehicleTokenId, address indexed signer);
    event OperatorChanged(address indexed operator, bool enabled);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner, uint256 readyAt);
    event OwnershipTransferCancelled(address indexed owner, address indexed pendingOwner);
    event NoncesCancelled(address indexed signer, address indexed by, uint256[] nonces);

    error SignatureExpired(uint256 deadline);
    error SignatureNotYetValid(uint256 validFrom);
    error ValidityTooLong(uint256 validFrom, uint256 deadline);
    error NonceAlreadyUsed(address signer, uint256 nonce);
    error InvalidSignature(address signer);
    error NotAdministrator(address account, address key);
    error NotAuthorized(address signer);
    error RegistryNotActive();
    error InvalidRecord();
    error RecordAlreadyExists(bytes32 recordId);
    error UnknownRecord(bytes32 recordId);
    error CorrectionsByOwnerOnly();
    error ServiceDateInFuture(uint64 serviceDate);
    error InvalidOperator(address operator);
    error OperatorUnchanged(address operator, bool enabled);
    error NotPendingOwner(address account);
    error OwnershipTransferNotReady(uint256 readyAt);
    error NoOwnershipTransfer();
    error UseSignedOperation();
    error TransfersDisabled();
    error RenounceDisabled();
    error NoVehicleRegistry();

    // ---------------------------------------------------------------------------------------------------
    // Initialization
    // ---------------------------------------------------------------------------------------------------

    constructor() {
        _disableInitializers();
    }

    /// @notice Called once by the factory on a fresh clone, with no data (the owner makes its data key).
    function initialize(string memory name_, string memory symbol_, address owner_, uint8 role_) external initializer {
        LSP8IdentifiableDigitalAssetInitAbstract._initialize(
            name_,
            symbol_,
            owner_,
            _LSP4_TOKEN_TYPE_NFT,
            _LSP8_TOKENID_FORMAT_UNIQUE_ID
        );
        __EIP712_init("MyCarBookServiceRegistry", "1");
        factory = msg.sender;
        role = role_;
    }

    // ---------------------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------------------

    function isOperator(address account) public view returns (bool) {
        return _registryOperators[account];
    }

    /// @notice True for the owner and for authorized operators: who may record services.
    function isAuthorized(address account) public view returns (bool) {
        return account == owner() || _registryOperators[account];
    }

    function isNonceUsed(address signer, uint256 nonce) public view returns (bool) {
        return _nonceBitmap[signer][nonce >> 8] & (1 << (nonce & 0xff)) != 0;
    }

    /// @notice True if `key` signs for `account` as an administrator: `account` itself (a key), a key with
    /// EDITPERMISSIONS on it, or its direct owner (an account owned by a key).
    function isAdministrator(address account, address key) public view returns (bool) {
        if (key == address(0)) return false;
        if (account.code.length == 0) return key == account;
        try IOwnerAccount(account).getData(bytes32(abi.encodePacked(PERMISSIONS_PREFIX, bytes2(0), key))) returns (
            bytes memory permissions
        ) {
            if (permissions.length == 32 && uint256(bytes32(permissions)) & ADMIN_PERMISSION != 0) return true;
        } catch {}
        try IOwnerAccount(account).owner() returns (address direct) {
            return direct == key;
        } catch {
            return false;
        }
    }

    /// @notice True while the factory's authorization of this register has not ended.
    function isActive() public view returns (bool) {
        return IServiceRegistryFactory(factory).isActive(address(this));
    }

    function recordOf(bytes32 recordId) external view returns (Record memory) {
        return _records[recordId];
    }

    /// @notice The EIP-712 domain separator (name "MyCarBookServiceRegistry", version "1").
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function hashPayload(RecordPayload calldata payload) public pure returns (bytes32) {
        return keccak256(abi.encode(payload));
    }

    // ---------------------------------------------------------------------------------------------------
    // Records (owner or operator)
    // ---------------------------------------------------------------------------------------------------

    /// @notice Records a service: mints the record token to the owner and stores what the chain may know.
    function recordService(
        RecordPayload calldata payload,
        address signer,
        Validity calldata validity,
        bytes calldata signature
    ) external {
        if (!isAuthorized(signer)) revert NotAuthorized(signer);
        bool byOwner = signer == owner();
        _useSignature(
            signer,
            keccak256(
                abi.encode(
                    RECORD_SERVICE_TYPEHASH,
                    signer,
                    hashPayload(payload),
                    validity.nonce,
                    validity.validFrom,
                    validity.deadline
                )
            ),
            validity,
            signature,
            byOwner
        );
        if (!isActive()) revert RegistryNotActive();
        if (
            payload.recordId == bytes32(0) ||
            payload.vehicleId == bytes32(0) ||
            payload.kmCommitment == bytes32(0) ||
            payload.contentHash == bytes32(0) ||
            payload.contentRef.length == 0 ||
            payload.serviceDate == 0
        ) revert InvalidRecord();
        if (payload.serviceDate > block.timestamp + FUTURE_DATE_TOLERANCE) {
            revert ServiceDateInFuture(payload.serviceDate);
        }
        if (_exists(payload.recordId)) revert RecordAlreadyExists(payload.recordId);
        if (payload.corrects != bytes32(0)) {
            if (!byOwner) revert CorrectionsByOwnerOnly();
            if (!_exists(payload.corrects)) revert UnknownRecord(payload.corrects);
        }

        _records[payload.recordId] = Record({
            vehicleId: payload.vehicleId,
            serviceDate: payload.serviceDate,
            recordedAt: uint64(block.timestamp),
            signer: signer,
            kmCommitment: payload.kmCommitment,
            contentHash: payload.contentHash,
            corrects: payload.corrects
        });
        _mint(owner(), payload.recordId, true, "");
        _setDataForTokenId(payload.recordId, RECORD_CONTENT_KEY, payload.contentRef);

        emit ServiceRecorded(
            payload.recordId,
            payload.vehicleId,
            signer,
            payload.serviceDate,
            payload.kmCommitment,
            payload.contentHash,
            payload.corrects,
            payload.contentRef
        );
    }

    /// @notice Hands a record's key to the vehicle's holder: the key wrapped for their vehicle key (§5.3).
    /// A later wrap (a new holder) replaces the earlier one; each stays in the events. Allowed after the
    /// authorization has ended: the holders keep access to what was recorded.
    function shareRecordKey(
        bytes32 recordId,
        bytes calldata wrap,
        address signer,
        Validity calldata validity,
        bytes calldata signature
    ) external {
        if (!isAuthorized(signer)) revert NotAuthorized(signer);
        _useSignature(
            signer,
            keccak256(
                abi.encode(
                    SHARE_RECORD_KEY_TYPEHASH,
                    signer,
                    recordId,
                    keccak256(wrap),
                    validity.nonce,
                    validity.validFrom,
                    validity.deadline
                )
            ),
            validity,
            signature,
            signer == owner()
        );
        if (!_exists(recordId)) revert UnknownRecord(recordId);
        if (wrap.length == 0) revert InvalidRecord();
        _setDataForTokenId(recordId, RECORD_KEY_WRAP_KEY, wrap);
        emit RecordKeyShared(recordId, signer, wrap);
    }

    /// @notice A dealer or manufacturer issues a verified vehicle token to this register's owner (§4.2).
    /// The vehicle registry checks the role and that this register is active.
    function issueVehicle(
        bytes32 vehicleId,
        bytes32 contentHash,
        bytes calldata recordRef,
        address signer,
        Validity calldata validity,
        bytes calldata signature
    ) external returns (bytes32 vehicleTokenId) {
        if (!isAuthorized(signer)) revert NotAuthorized(signer);
        _useSignature(
            signer,
            keccak256(
                abi.encode(
                    ISSUE_VEHICLE_TYPEHASH,
                    signer,
                    vehicleId,
                    contentHash,
                    keccak256(recordRef),
                    validity.nonce,
                    validity.validFrom,
                    validity.deadline
                )
            ),
            validity,
            signature,
            signer == owner()
        );
        address vehicles = IServiceRegistryFactory(factory).vehicleRegistry();
        if (vehicles == address(0)) revert NoVehicleRegistry();
        vehicleTokenId = IVehicleRegistry(vehicles).issueVerified(vehicleId, contentHash, recordRef);
        emit VehicleIssued(vehicleId, vehicleTokenId, signer);
    }

    /// @notice Cancels unsent signatures of `signer` by their nonces. Signed by `signer` itself (a phone
    /// cancelling its own), or by the owner (an administrator key) for any signer.
    function cancelNoncesSigned(
        address signer,
        uint256[] calldata nonces,
        address by,
        Validity calldata validity,
        bytes calldata signature
    ) external {
        bool byOwner = by == owner();
        if (by != signer && !byOwner) revert NotAuthorized(by);
        _useSignature(
            by,
            keccak256(
                abi.encode(
                    CANCEL_NONCES_TYPEHASH,
                    signer,
                    keccak256(abi.encodePacked(nonces)),
                    validity.nonce,
                    validity.validFrom,
                    validity.deadline
                )
            ),
            validity,
            signature,
            byOwner
        );
        for (uint256 i; i < nonces.length; ++i) {
            _nonceBitmap[signer][nonces[i] >> 8] |= 1 << (nonces[i] & 0xff);
        }
        emit NoncesCancelled(signer, by, nonces);
    }

    // ---------------------------------------------------------------------------------------------------
    // Owner operations, signed by an administrator key of the owner's account
    // ---------------------------------------------------------------------------------------------------

    function setOperatorSigned(
        address operator,
        bool enabled,
        Validity calldata validity,
        bytes calldata signature
    ) external {
        _useSignature(
            owner(),
            keccak256(
                abi.encode(
                    SET_OPERATOR_TYPEHASH,
                    operator,
                    enabled,
                    validity.nonce,
                    validity.validFrom,
                    validity.deadline
                )
            ),
            validity,
            signature,
            true
        );
        if (operator == address(0) || operator == address(this) || operator == owner()) {
            revert InvalidOperator(operator);
        }
        if (_registryOperators[operator] == enabled) revert OperatorUnchanged(operator, enabled);
        _registryOperators[operator] = enabled;
        if (enabled) {
            ++operatorCount;
        } else {
            --operatorCount;
        }
        emit OperatorChanged(operator, enabled);
    }

    /// @notice Writes ERC725Y data of the register (data-key wraps and epochs, LSP4 metadata). The LSP4 name,
    /// symbol and token type and the LSP8 token ID format stay read-only, as in LSP8.
    function setDataSigned(
        bytes32[] calldata dataKeys,
        bytes[] calldata dataValues,
        Validity calldata validity,
        bytes calldata signature
    ) external {
        _useSignature(
            owner(),
            keccak256(
                abi.encode(
                    SET_DATA_TYPEHASH,
                    keccak256(abi.encodePacked(dataKeys)),
                    keccak256(abi.encode(dataValues)),
                    validity.nonce,
                    validity.validFrom,
                    validity.deadline
                )
            ),
            validity,
            signature,
            true
        );
        if (dataKeys.length == 0 || dataKeys.length != dataValues.length) revert InvalidRecord();
        for (uint256 i; i < dataKeys.length; ++i) {
            _setData(dataKeys[i], dataValues[i]);
        }
    }

    /// @notice Starts an ownership transfer; `newOwner` may accept it after `OWNERSHIP_DELAY`. Starting
    /// another one replaces it and starts the wait again.
    function transferOwnershipSigned(address newOwner, Validity calldata validity, bytes calldata signature) external {
        _useSignature(
            owner(),
            keccak256(
                abi.encode(TRANSFER_OWNERSHIP_TYPEHASH, newOwner, validity.nonce, validity.validFrom, validity.deadline)
            ),
            validity,
            signature,
            true
        );
        if (newOwner == address(0) || newOwner == owner()) revert NotPendingOwner(newOwner);
        pendingOwner = newOwner;
        ownershipTransferReadyAt = block.timestamp + OWNERSHIP_DELAY;
        emit OwnershipTransferStarted(owner(), newOwner, ownershipTransferReadyAt);
    }

    /// @notice Cancels the pending ownership transfer to `pendingOwner_`.
    function cancelOwnershipTransferSigned(
        address pendingOwner_,
        Validity calldata validity,
        bytes calldata signature
    ) external {
        _useSignature(
            owner(),
            keccak256(
                abi.encode(
                    CANCEL_OWNERSHIP_TRANSFER_TYPEHASH,
                    pendingOwner_,
                    validity.nonce,
                    validity.validFrom,
                    validity.deadline
                )
            ),
            validity,
            signature,
            true
        );
        if (pendingOwner == address(0) || pendingOwner != pendingOwner_) revert NoOwnershipTransfer();
        _clearPendingOwner();
        emit OwnershipTransferCancelled(owner(), pendingOwner_);
    }

    /// @notice Completes an ownership transfer, signed by an administrator key of the pending owner, once
    /// `ownershipTransferReadyAt` has passed. `syncHolders` then moves the records.
    function acceptOwnershipSigned(Validity calldata validity, bytes calldata signature) external {
        address newOwner = pendingOwner;
        if (newOwner == address(0)) revert NoOwnershipTransfer();
        if (block.timestamp < ownershipTransferReadyAt) revert OwnershipTransferNotReady(ownershipTransferReadyAt);
        _useSignature(
            newOwner,
            keccak256(
                abi.encode(ACCEPT_OWNERSHIP_TYPEHASH, newOwner, validity.nonce, validity.validFrom, validity.deadline)
            ),
            validity,
            signature,
            true
        );
        _clearPendingOwner();
        _transferOwnership(newOwner);
    }

    // ---------------------------------------------------------------------------------------------------
    // Direct owner paths: closed (every owner operation is signed and checked)
    // ---------------------------------------------------------------------------------------------------

    function setData(bytes32, bytes memory) public payable virtual override {
        revert UseSignedOperation();
    }

    function setDataBatch(bytes32[] memory, bytes[] memory) public payable virtual override {
        revert UseSignedOperation();
    }

    function setDataForTokenId(bytes32, bytes32, bytes memory) public virtual override {
        revert UseSignedOperation();
    }

    function setDataBatchForTokenIds(bytes32[] memory, bytes32[] memory, bytes[] memory) public virtual override {
        revert UseSignedOperation();
    }

    function transferOwnership(address) public virtual override {
        revert UseSignedOperation();
    }

    /// @notice Disabled: a register without an owner could never be administered again.
    function renounceOwnership() public virtual override {
        revert RenounceDisabled();
    }

    // ---------------------------------------------------------------------------------------------------
    // Tokens
    // ---------------------------------------------------------------------------------------------------

    /// @notice Moves the given records to the current owner after an ownership change. Anyone may call it:
    /// it can only move records to the owner.
    function syncHolders(bytes32[] calldata tokenIds) external {
        address holder = owner();
        _syncing = true;
        for (uint256 i; i < tokenIds.length; ++i) {
            address current = tokenOwnerOf(tokenIds[i]);
            if (current != holder) {
                _transfer(current, holder, tokenIds[i], true, "");
            }
        }
        _syncing = false;
    }

    /// @dev Records are the business's receipts: only minting and `syncHolders` move them.
    function _beforeTokenTransfer(
        address from,
        address to,
        bytes32 tokenId,
        bool force,
        bytes memory data
    ) internal virtual override {
        if (from != address(0) && (!_syncing || to != owner())) revert TransfersDisabled();
        super._beforeTokenTransfer(from, to, tokenId, force, data);
    }

    // ---------------------------------------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------------------------------------

    /// @dev Checks the validity window, uses the nonce and checks the signature (ERC-1271 for contract
    /// accounts); `admin`: for a contract account, the key that signed must be an administrator of it.
    function _useSignature(
        address signer,
        bytes32 structHash,
        Validity calldata validity,
        bytes calldata signature,
        bool admin
    ) internal {
        if (block.timestamp > validity.deadline) revert SignatureExpired(validity.deadline);
        if (validity.validFrom > block.timestamp + MAX_CLOCK_SKEW) revert SignatureNotYetValid(validity.validFrom);
        if (validity.deadline > validity.validFrom + MAX_VALIDITY) {
            revert ValidityTooLong(validity.validFrom, validity.deadline);
        }
        uint256 word = validity.nonce >> 8;
        uint256 bit = 1 << (validity.nonce & 0xff);
        if (_nonceBitmap[signer][word] & bit != 0) revert NonceAlreadyUsed(signer, validity.nonce);
        _nonceBitmap[signer][word] |= bit;
        bytes32 digest = _hashTypedDataV4(structHash);
        if (!SignatureChecker.isValidSignatureNow(signer, digest, signature)) revert InvalidSignature(signer);
        if (admin && signer.code.length != 0) {
            (address key, ECDSA.RecoverError err) = ECDSA.tryRecover(digest, signature);
            if (err != ECDSA.RecoverError.NoError || !isAdministrator(signer, key)) {
                revert NotAdministrator(signer, key);
            }
        }
    }

    function _clearPendingOwner() internal {
        pendingOwner = address(0);
        ownershipTransferReadyAt = 0;
    }
}
