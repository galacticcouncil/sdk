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

interface IPrime is IERC20 {
    function deposit(uint256 assets, address receiver) external returns (uint256 shares);
    function redeem(uint256 shares, address receiver, address owner) external returns (uint256 assets);
    function price() external view returns (uint256);
}

struct MarketParams {
    address loanToken;
    address collateralToken;
    address oracle;
    address irm;
    uint256 lltv;
}

interface IMorpho {
    function createMarket(MarketParams memory p) external;
    function supply(MarketParams memory p, uint256 assets, uint256 shares, address onBehalf, bytes memory data)
        external
        returns (uint256, uint256);
    function supplyCollateral(MarketParams memory p, uint256 assets, address onBehalf, bytes memory data) external;
    function borrow(MarketParams memory p, uint256 assets, uint256 shares, address onBehalf, address receiver)
        external
        returns (uint256, uint256);
    function repay(MarketParams memory p, uint256 assets, uint256 shares, address onBehalf, bytes memory data)
        external
        returns (uint256, uint256);
    function withdrawCollateral(MarketParams memory p, uint256 assets, address onBehalf, address receiver) external;
    function position(bytes32 id, address user)
        external
        view
        returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral);
    function market(bytes32 id)
        external
        view
        returns (uint128 supplied, uint128 supplyShares, uint128 borrowed, uint128 borrowShares, uint128 updated, uint128 fee);
}

/// @notice Loops a stand-in PRIME on Morpho (Sepolia) from the hydrationX testnet: borrow USDC against PRIME,
///         buy more PRIME, supply it again. Each open or close is one L2 transaction. The position belongs to
///         `l1Account`, this contract's EEZ proxy on Sepolia. Test only: the USDC comes from Aave's faucet.
contract L2PrimeLoop {
    IEEZL2 internal constant EEZ_L2 = IEEZL2(0x4B2760F84B83d6b3829E30A7573B0172B6d6402C);
    address internal constant EEZ_L1 = 0x4Cb384E37d38A4B14ff3D2C294E43f17a8c1A626;
    address internal constant FACTORY = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    address internal constant FAUCET = 0xC959483DBa39aa9E78757139af0e9a2EDEb3f42D;
    address internal constant USDC = 0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8;
    address internal constant MORPHO = 0xd011EE229E7459ba1ddd22631eF7bF528d424A14;
    address internal constant IRM = 0x8C5dDCD3F601c91D1BF51c8ec26066010ACAbA7c;
    uint256 internal constant LLTV = 0.86e18; // as in the PRIME markets on mainnet

    address public immutable owner;
    address public immutable l1Account;
    address public immutable PRIME;
    bytes32 public immutable marketId;
    address public immutable factory; // the proxy the owner's wallet calls to deploy PRIME on Sepolia
    IFaucet public immutable faucet;
    IERC20 public immutable usdc;
    IPrime public immutable prime;
    IMorpho public immutable morpho;

    /// @dev What each round supplied and borrowed, and the debt in Morpho shares. Kept from the calls' return
    ///      values, so a transaction reads the position only once, after its last write.
    uint256[] internal lots;
    uint256[] internal loans;
    uint256 internal owedShares;

    /// @param collateral tPRIME, 6 decimals. @param debt USDC, 6 decimals. @param price 1e36. @param ltv 1e18.
    event Position(uint256 collateral, uint256 borrowShares, uint256 debt, uint256 price, uint256 ltv);

    error NotOwner();
    error AlreadyOpen();
    error LtvTooHigh(uint256 ltv, uint256 maxLtv);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address prime_) {
        owner = msg.sender;
        PRIME = prime_;
        marketId = keccak256(abi.encode(MarketParams(USDC, prime_, prime_, IRM, LLTV)));
        factory = EEZ_L2.getOrCreateCrossChainProxy(FACTORY, 0);
        faucet = IFaucet(EEZ_L2.getOrCreateCrossChainProxy(FAUCET, 0));
        usdc = IERC20(EEZ_L2.getOrCreateCrossChainProxy(USDC, 0));
        prime = IPrime(EEZ_L2.getOrCreateCrossChainProxy(prime_, 0));
        morpho = IMorpho(EEZ_L2.getOrCreateCrossChainProxy(MORPHO, 0));
        bytes32 salt = keccak256(abi.encodePacked(EEZ_L2.ROLLUP_ID(), address(this)));
        l1Account = address(
            uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), EEZ_L1, salt, EEZ_L2.PROXY_INIT_CODE_HASH()))))
        );
    }

    /// @notice Creates the PRIME market on Morpho and lends 9,000 test USDC into it. The other 1,000 buys PRIME
    ///         that is never sold: an emptied vault would round its price to a wrong value.
    /// @param newMarket False when the market already exists. It is the same for every copy of this contract.
    function setup(bool newMarket) external onlyOwner {
        usdc.approve(PRIME, type(uint256).max);
        usdc.approve(MORPHO, type(uint256).max);
        prime.approve(MORPHO, type(uint256).max);
        if (newMarket) morpho.createMarket(_params());
        faucet.mint(USDC, l1Account, 10_000e6); // the faucet's limit per call
        prime.deposit(1_000e6, l1Account);
        morpho.supply(_params(), 9_000e6, 0, l1Account, "");
    }

    /// @param amount USDC to start with, 6 decimals.
    /// @param loops Times to borrow and buy again.
    /// @param ratioBps Share of the previous amount to borrow each time.
    function open(uint256 amount, uint256 loops, uint256 ratioBps, uint256 maxLtv) external onlyOwner {
        if (lots.length != 0) revert AlreadyOpen();
        faucet.mint(USDC, l1Account, amount);
        _buyAndSupply(amount);
        for (uint256 i; i < loops; ++i) {
            amount = amount * ratioBps / 10_000;
            (, uint256 shares) = morpho.borrow(_params(), amount, 0, l1Account, l1Account);
            owedShares += shares;
            loans.push(amount);
            _buyAndSupply(amount);
        }
        uint256 ltv = _read();
        if (ltv > maxLtv) revert LtvTooHigh(ltv, maxLtv);
    }

    /// @notice Unwinds round by round, then sells part of the first lot for the interest. The USDC stays on `l1Account`.
    function close() external onlyOwner {
        for (uint256 i = loans.length; i > 0; --i) {
            uint256 got = _withdrawAndSell(lots[i]);
            uint256 pay = got < loans[i - 1] ? got : loans[i - 1];
            (, uint256 shares) = morpho.repay(_params(), pay, 0, l1Account, "");
            owedShares -= shares;
        }
        uint256 rest = lots[0];
        if (owedShares != 0) {
            _withdrawAndSell(rest / 10);
            morpho.repay(_params(), 0, owedShares, l1Account, "");
            rest -= rest / 10;
        }
        _withdrawAndSell(rest);
        delete lots;
        delete loans;
        delete owedShares;
        _read();
    }

    /// @notice Reads the position from Morpho without changing it. Interest since the last write is not included.
    function refresh() external {
        _read();
    }

    function _buyAndSupply(uint256 amount) internal {
        uint256 shares = prime.deposit(amount, l1Account);
        morpho.supplyCollateral(_params(), shares, l1Account, "");
        lots.push(shares);
    }

    function _withdrawAndSell(uint256 shares) internal returns (uint256) {
        morpho.withdrawCollateral(_params(), shares, l1Account, l1Account);
        return prime.redeem(shares, l1Account, l1Account);
    }

    function _read() internal returns (uint256 ltv) {
        (, uint256 borrowShares, uint256 collateral) = morpho.position(marketId, l1Account);
        (,, uint256 borrowed, uint256 totalShares,,) = morpho.market(marketId);
        uint256 price = prime.price();
        // Morpho's own rounding: up, with 1 virtual asset and 1e6 virtual shares.
        uint256 debt = (borrowShares * (borrowed + 1) + totalShares + 1e6 - 1) / (totalShares + 1e6);
        if (debt != 0) ltv = debt * 1e18 / (collateral * price / 1e36);
        emit Position(collateral, borrowShares, debt, price, ltv);
    }

    function _params() internal view returns (MarketParams memory) {
        return MarketParams(USDC, PRIME, PRIME, IRM, LLTV);
    }
}
