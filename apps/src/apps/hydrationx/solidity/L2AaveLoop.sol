// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

interface IEEZL2 {
    function getOrCreateCrossChainProxy(address original, uint64 rollupId) external returns (address);
    function PROXY_INIT_CODE_HASH() external view returns (bytes32);
    function ROLLUP_ID() external view returns (uint64);
}

interface IFaucet {
    function mint(address token, address to, uint256 amount) external returns (uint256);
}

interface IERC20 {
    function approve(address spender, uint256 amount) external returns (bool);
}

interface IPool {
    function supply(address asset, uint256 amount, address onBehalfOf, uint16 referral) external;
    function borrow(address asset, uint256 amount, uint256 rateMode, uint16 referral, address onBehalfOf) external;
    function repayWithATokens(address asset, uint256 amount, uint256 rateMode) external returns (uint256);
    function withdraw(address asset, uint256 amount, address to) external returns (uint256);
    function getUserAccountData(address user)
        external
        view
        returns (uint256 collateral, uint256 debt, uint256 available, uint256 threshold, uint256 ltv, uint256 health);
}

/// @notice Opens and closes a leveraged Aave v3 position on Sepolia from the hydrationX testnet.
///         Each open or close is one L2 transaction. The position belongs to `l1Account`, this
///         contract's EEZ proxy on Sepolia. Test only: the collateral comes from Aave's faucet.
contract L2AaveLoop {
    IEEZL2 internal constant EEZ_L2 = IEEZL2(0x4B2760F84B83d6b3829E30A7573B0172B6d6402C);
    address internal constant EEZ_L1 = 0x4Cb384E37d38A4B14ff3D2C294E43f17a8c1A626;
    address internal constant FAUCET = 0xC959483DBa39aa9E78757139af0e9a2EDEb3f42D;
    address internal constant POOL = 0x6Ae43d3271ff6888e7Fc43Fd7321a503ff738951;
    address internal constant WBTC = 0x29f2D40B0605204364af54EC677bD022dA425d03;

    address public immutable owner;
    address public immutable l1Account;
    IFaucet public immutable faucet;
    IPool public immutable pool;
    IERC20 public immutable wbtc;

    /// @notice Aave's values as the last open or close read them. 8 decimals (USD), health 18.
    uint256 public collateral;
    uint256 public debt;
    uint256 public health;

    event Position(uint256 collateral, uint256 debt, uint256 health);

    error NotOwner();
    error HealthTooLow(uint256 health, uint256 minHealth);

    constructor() {
        owner = msg.sender;
        faucet = IFaucet(EEZ_L2.getOrCreateCrossChainProxy(FAUCET, 0));
        pool = IPool(EEZ_L2.getOrCreateCrossChainProxy(POOL, 0));
        wbtc = IERC20(EEZ_L2.getOrCreateCrossChainProxy(WBTC, 0));
        bytes32 salt = keccak256(abi.encodePacked(EEZ_L2.ROLLUP_ID(), address(this)));
        l1Account = address(
            uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), EEZ_L1, salt, EEZ_L2.PROXY_INIT_CODE_HASH()))))
        );
    }

    /// @notice Reads the position from Aave without changing it.
    function refresh() external {
        _read();
    }

    /// @param amount First collateral, 8 decimals.
    /// @param loops Times to borrow and supply again.
    /// @param ratioBps Share of the previous supply to borrow each time. Aave allows up to 7000.
    function open(uint256 amount, uint256 loops, uint256 ratioBps, uint256 minHealth) external {
        if (msg.sender != owner) revert NotOwner();
        faucet.mint(WBTC, l1Account, amount);
        wbtc.approve(POOL, type(uint256).max);
        pool.supply(WBTC, amount, l1Account, 0);
        for (uint256 i; i < loops; ++i) {
            amount = amount * ratioBps / 10_000;
            pool.borrow(WBTC, amount, 2, 0, l1Account);
            pool.supply(WBTC, amount, l1Account, 0);
        }
        _read();
        if (health < minHealth) revert HealthTooLow(health, minHealth);
    }

    function close() external {
        if (msg.sender != owner) revert NotOwner();
        pool.repayWithATokens(WBTC, type(uint256).max, 2);
        pool.withdraw(WBTC, type(uint256).max, l1Account);
        _read();
    }

    /// @dev Read once per transaction, after the last write, so the stored values are the final ones.
    function _read() internal {
        (collateral, debt,,,, health) = pool.getUserAccountData(l1Account);
        emit Position(collateral, debt, health);
    }
}
