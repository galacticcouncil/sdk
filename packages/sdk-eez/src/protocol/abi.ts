import { parseAbi } from 'viem';

/** Registry on Ethereum, core v0.1.0. */
export const REGISTRY_ABI = parseAbi([
  'struct RollupIdWithProofSystems { uint64 rollupId; uint64[] proofSystemIndexes; bytes32 builderData; }',
  'struct ExpectedRootPerRollup { uint64 rollupId; bytes32 root; }',
  'struct RollupUpdate { uint64 rollupId; uint192 newEtherBalance; bytes32 currentRoot; bytes32 newRoot; }',
  'struct L2ToL1Call { uint16 revertNextNCalls; bool isStatic; uint64 gas; address sourceAddress; uint64 sourceRollupId; address targetAddress; uint256 value; bytes data; }',
  'struct ExpectedL1ToL2Call { bytes32 expectedL1toL2Hash; L2ToL1Call[] l2ToL1Calls; bytes32 rollingHash; bool success; bytes returnData; }',
  'struct ExecutionEntry { RollupUpdate[] rollupUpdates; bytes32 proxyEntryHash; L2ToL1Call[] l2ToL1Calls; ExpectedL1ToL2Call[] expectedL1ToL2Calls; bytes32 rollingHash; uint64 destinationRollupId; bool success; bytes returnData; }',
  'struct StaticExecutionEntry { ExpectedRootPerRollup[] expectedRoots; bytes32 proxyEntryHash; L2ToL1Call[] l2ToL1Calls; bytes32 rollingHash; uint64 destinationRollupId; bool success; bytes returnData; }',
  'struct Batch { ExpectedRootPerRollup[] expectedRootPerRollup; ExecutionEntry[] entries; StaticExecutionEntry[] staticEntries; uint256 immediateEntryCount; uint256 immediateStaticEntryCount; address[] proofSystems; RollupIdWithProofSystems[] rollupIdsWithProofSystems; uint256[] blobIndices; bytes callData; bytes[] proofs; bool bindMsgSenderInPublicInput; }',
  'function postAndVerifyBatch(Batch batch)',
  'function computeCrossChainProxyAddress(address originalAddress, uint64 originalRollupId) view returns (address)',
  'function rollups(uint64 rollupId) view returns (address rollupContract, bytes32 root, uint256 etherBalance)',
  'event BatchPosted(bytes32 sharedPublicInput, uint64[] rollupIds)',
  'event L2ExecutionPerformed(uint64 indexed rollupId, bytes32 newRoot, uint256 etherBalance)',
  'event CallResult(uint256 indexed entryIndex, uint256 indexed callNumber, bool success, bytes returnData)',
  'event EntryExecuted(uint256 indexed entryIndex, bytes32 rollingHash)',
  'event L2TxSkipped(uint256 indexed entryIndex, bytes revertData)',
  'event CrossChainCallExecuted(bytes32 indexed crossChainCallHash, address indexed proxy, address sourceAddress, bytes callData, uint256 value)',
]);

/** Manager on the L2. Two of its events differ from the registry's of the same name. */
export const EEZL2_ABI = parseAbi([
  'struct CrossChainCall { uint16 revertNextNCalls; bool isStatic; uint64 gas; address sourceAddress; uint64 sourceRollupId; address targetAddress; uint256 value; bytes data; }',
  'struct ExpectedOutgoingCrossChainCall { bytes32 expectedOutgoingHash; CrossChainCall[] incomingCalls; bytes32 rollingHash; bool success; bytes returnData; }',
  'struct ExecutionEntry { bytes32 proxyEntryHash; CrossChainCall[] incomingCalls; ExpectedOutgoingCrossChainCall[] expectedOutgoingCalls; bytes32 rollingHash; bool success; bytes returnData; }',
  'struct StaticExecutionEntryL2 { uint256 expectedEntryIndex; bytes32 proxyEntryHash; CrossChainCall[] incomingCalls; bytes32 rollingHash; bool success; bytes returnData; }',
  'event ExecutionTableLoaded(ExecutionEntry[] entries, StaticExecutionEntryL2[] staticEntries)',
  'event CrossChainCallExecuted(bytes32 indexed crossChainCallHash, address indexed proxy, address sourceAddress, bytes callData, uint256 value, uint64 callGas)',
  'event CallResult(uint256 indexed entryIndex, uint256 indexed callNumber, bool success, bytes returnData)',
  'event EntryExecuted(uint256 indexed entryIndex, bytes32 rollingHash, uint256 incomingCallsProcessed, uint256 outgoingCallsConsumed)',
  'event IncomingCrossChainCallExecuted(bytes32 indexed crossChainCallHash, bool isStatic, address sourceAddress, uint64 sourceRollup, address destination, uint256 value, uint64 callGas, bytes data)',
]);

/** The same on both. */
export const PROXY_ABI = parseAbi([
  'function computeCrossChainProxyAddress(address originalAddress, uint64 originalRollupId) view returns (address)',
  'function getOrCreateCrossChainProxy(address originalAddress, uint64 originalRollupId) returns (address proxy)',
  'function authorizedProxies(address proxy) view returns (bool isProxy, address originalAddress, uint64 originalRollupId)',
]);
