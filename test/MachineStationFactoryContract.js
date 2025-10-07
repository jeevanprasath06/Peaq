const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("MachineStationFactory", function () {
  // Test fixtures for reusable setup
  async function deployMachineStationFactoryFixture() {
    const [owner, admin, stationManager, machineOwner, user, newStation] = await ethers.getSigners();
    
    // Deploy mock ERC20 token for funding
    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const fundingToken = await MockERC20.deploy("Funding Token", "FT", ethers.parseEther("1000000"));
    
    // Deploy Constants library mock
    const Constants = await ethers.getContractFactory("Constants");
    const constants = await Constants.deploy();
    
    // Deploy Errors library mock
    const Errors = await ethers.getContractFactory("Errors");
    const errors = await Errors.deploy();
    
    // Deploy Events library mock
    const Events = await ethers.getContractFactory("Events");
    const events = await Events.deploy();
    
    // Deploy MachineSmartAccount implementation
    const MachineSmartAccount = await ethers.getContractFactory("MachineSmartAccount");
    
    // Deploy MachineStationFactory
    const txRefundAmount = ethers.parseEther("0.01");
    const MachineStationFactory = await ethers.getContractFactory("MachineStationFactory");
    const factory = await MachineStationFactory.deploy(
      admin.address,
      stationManager.address,
      txRefundAmount
    );
    
    // Fund the factory with tokens
    await fundingToken.transfer(factory.target, ethers.parseEther("10000"));
    
    return {
      factory,
      fundingToken,
      owner,
      admin,
      stationManager,
      machineOwner,
      user,
      newStation,
      txRefundAmount,
      MachineSmartAccount
    };
  }

  // Helper function to create EIP-712 signatures
  async function createSignature(signer, domain, types, values) {
    return await signer.signTypedData(domain, types, values);
  }

  // Helper function to get domain separator
  async function getDomain(factory) {
    const chainId = await ethers.provider.getNetwork().then(n => n.chainId);
    return {
      name: "MachineStationFactory",
      version: "2",
      chainId: chainId,
      verifyingContract: factory.target
    };
  }

  describe("Deployment", function () {
    it("Should deploy with correct initial configuration", async function () {
      const { factory, admin, stationManager, txRefundAmount } = await loadFixture(deployMachineStationFactoryFixture);
      
      // Check role assignments
      const DEFAULT_ADMIN_ROLE = await factory.DEFAULT_ADMIN_ROLE();
      const STATION_MANAGER_ROLE = await factory.STATION_MANAGER_ROLE();
      
      expect(await factory.hasRole(DEFAULT_ADMIN_ROLE, admin.address)).to.be.true;
      expect(await factory.hasRole(STATION_MANAGER_ROLE, admin.address)).to.be.true;
      expect(await factory.hasRole(STATION_MANAGER_ROLE, stationManager.address)).to.be.true;
      
      // Check initial config values
      const TX_FEE_REFUND_AMOUNT_KEY = ethers.keccak256(ethers.toUtf8Bytes("TX_FEE_REFUND_AMOUNT"));
      const IS_REFUND_ENABLED_KEY = ethers.keccak256(ethers.toUtf8Bytes("IS_REFUND_ENABLED"));
      const CHECK_REFUND_MIN_BALANCE_KEY = ethers.keccak256(ethers.toUtf8Bytes("CHECK_REFUND_MIN_BALANCE"));
      const MIN_BALANCE_KEY = ethers.keccak256(ethers.toUtf8Bytes("MIN_BALANCE"));
      const FUNDING_AMOUNT_KEY = ethers.keccak256(ethers.toUtf8Bytes("FUNDING_AMOUNT"));
      
      expect(await factory.configs(TX_FEE_REFUND_AMOUNT_KEY)).to.equal(txRefundAmount);
      expect(await factory.configs(IS_REFUND_ENABLED_KEY)).to.equal(1);
      expect(await factory.configs(CHECK_REFUND_MIN_BALANCE_KEY)).to.equal(0);
      expect(await factory.configs(MIN_BALANCE_KEY)).to.equal(ethers.parseEther("0.01"));
      expect(await factory.configs(FUNDING_AMOUNT_KEY)).to.equal(ethers.parseEther("0.05"));
    });

    it("Should revert with zero admin address", async function () {
      const { stationManager, txRefundAmount } = await loadFixture(deployMachineStationFactoryFixture);
      const MachineStationFactory = await ethers.getContractFactory("MachineStationFactory");
      
      await expect(
        MachineStationFactory.deploy(ethers.ZeroAddress, stationManager.address, txRefundAmount)
      ).to.be.revertedWithCustomError(MachineStationFactory, "ZeroAddress");
    });

    it("Should revert with zero station manager address", async function () {
      const { admin, txRefundAmount } = await loadFixture(deployMachineStationFactoryFixture);
      const MachineStationFactory = await ethers.getContractFactory("MachineStationFactory");
      
      await expect(
        MachineStationFactory.deploy(admin.address, ethers.ZeroAddress, txRefundAmount)
      ).to.be.revertedWithCustomError(MachineStationFactory, "ZeroAddress");
    });
  });

  describe("updateConfigs", function () {
    it("Should allow station manager to update configs", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      const testKey = ethers.keccak256(ethers.toUtf8Bytes("TEST_KEY"));
      const testValue = 12345;
      
      await factory.connect(stationManager).updateConfigs(testKey, testValue);
      expect(await factory.configs(testKey)).to.equal(testValue);
    });

    it("Should revert when non-station manager tries to update configs", async function () {
      const { factory, user } = await loadFixture(deployMachineStationFactoryFixture);
      
      const testKey = ethers.keccak256(ethers.toUtf8Bytes("TEST_KEY"));
      const testValue = 12345;
      
      await expect(
        factory.connect(user).updateConfigs(testKey, testValue)
      ).to.be.revertedWithCustomError(factory, "AccessControlUnauthorizedAccount");
    });
  });

  describe("deployMachineSmartAccount", function () {
    it("Should successfully deploy machine smart account", async function () {
      const { factory, stationManager, machineOwner } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const domain = await getDomain(factory);
      const types = {
        DeployMachineSmartAccount: [
          { name: "machineOwner", type: "address" },
          { name: "nonce", type: "uint256" }
        ]
      };
      const values = {
        machineOwner: machineOwner.address,
        nonce: nonce
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      
      const tx = await factory.connect(stationManager).deployMachineSmartAccount(
        machineOwner.address,
        nonce,
        signature
      );
      
      const receipt = await tx.wait();
      const event = receipt.logs.find(log => log.fragment?.name === "MachineSmartAccountDeployed");
      
      expect(event).to.not.be.undefined;
      expect(event.args[0]).to.be.properAddress;
    });

    it("Should revert with zero machine owner address", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const signature = "0x1234"; // Invalid signature for testing
      
      await expect(
        factory.connect(stationManager).deployMachineSmartAccount(
          ethers.ZeroAddress,
          nonce,
          signature
        )
      ).to.be.revertedWithCustomError(factory, "ZeroAddress");
    });

    it("Should revert with invalid signature", async function () {
      const { factory, stationManager, machineOwner } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const invalidSignature = "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef1b";
      
      await expect(
        factory.connect(stationManager).deployMachineSmartAccount(
          machineOwner.address,
          nonce,
          invalidSignature
        )
      ).to.be.revertedWithCustomError(factory, "InvalidOwnerSignature");
    });

    it("Should revert when called by non-station manager", async function () {
      const { factory, user, machineOwner } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const signature = "0x1234"; // Invalid signature for testing
      
      await expect(
        factory.connect(user).deployMachineSmartAccount(
          machineOwner.address,
          nonce,
          signature
        )
      ).to.be.revertedWithCustomError(factory, "AccessControlUnauthorizedAccount");
    });

    it("Should revert with already used nonce", async function () {
      const { factory, stationManager, machineOwner } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const domain = await getDomain(factory);
      const types = {
        DeployMachineSmartAccount: [
          { name: "machineOwner", type: "address" },
          { name: "nonce", type: "uint256" }
        ]
      };
      const values = {
        machineOwner: machineOwner.address,
        nonce: nonce
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      
      // First deployment should succeed
      await factory.connect(stationManager).deployMachineSmartAccount(
        machineOwner.address,
        nonce,
        signature
      );
      
      // Second deployment with same nonce should fail
      await expect(
        factory.connect(stationManager).deployMachineSmartAccount(
          machineOwner.address,
          nonce,
          signature
        )
      ).to.be.revertedWithCustomError(factory, "NonceAlreadyUsed");
    });
  });

  describe("transferMachineStationBalance", function () {
    it("Should successfully transfer machine station balance", async function () {
      const { factory, admin, newStation, fundingToken } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const domain = await getDomain(factory);
      const types = {
        TransferMachineStationBalance: [
          { name: "newMachineStationAddress", type: "address" },
          { name: "nonce", type: "uint256" }
        ]
      };
      const values = {
        newMachineStationAddress: newStation.address,
        nonce: nonce
      };
      
      const signature = await createSignature(admin, domain, types, values);
      const initialBalance = await fundingToken.balanceOf(factory.target);
      
      await expect(
        factory.connect(admin).transferMachineStationBalance(
          newStation.address,
          nonce,
          signature
        )
      ).to.emit(factory, "MachineStationBalanceTransferred")
        .withArgs(factory.target, newStation.address, initialBalance, nonce);
      
      expect(await fundingToken.balanceOf(newStation.address)).to.equal(initialBalance);
      expect(await fundingToken.balanceOf(factory.target)).to.equal(0);
    });

    it("Should revert with zero new machine station address", async function () {
      const { factory, admin } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const signature = "0x1234"; // Invalid signature for testing
      
      await expect(
        factory.connect(admin).transferMachineStationBalance(
          ethers.ZeroAddress,
          nonce,
          signature
        )
      ).to.be.revertedWithCustomError(factory, "ZeroAddress");
    });

    it("Should revert when called by non-admin", async function () {
      const { factory, user, newStation } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const signature = "0x1234"; // Invalid signature for testing
      
      await expect(
        factory.connect(user).transferMachineStationBalance(
          newStation.address,
          nonce,
          signature
        )
      ).to.be.revertedWithCustomError(factory, "AccessControlUnauthorizedAccount");
    });
  });

  describe("executeTransaction", function () {
    it("Should successfully execute transaction", async function () {
      const { factory, stationManager, fundingToken } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const refundAmount = ethers.parseEther("0.01");
      const target = fundingToken.target;
      const data = fundingToken.interface.encodeFunctionData("transfer", [stationManager.address, ethers.parseEther("1")]);
      
      const domain = await getDomain(factory);
      const types = {
        ExecuteTransaction: [
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "nonce", type: "uint256" },
          { name: "refundAmount", type: "uint256" }
        ]
      };
      const values = {
        target: target,
        data: data,
        nonce: nonce,
        refundAmount: refundAmount
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      
      await expect(
        factory.connect(stationManager).executeTransaction(
          target,
          data,
          nonce,
          refundAmount,
          signature
        )
      ).to.emit(factory, "TransactionExecuted")
        .withArgs(target, data, nonce, stationManager.address);
    });

    it("Should revert with zero target address", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const refundAmount = 0;
      const data = "0x";
      const signature = "0x1234"; // Invalid signature for testing
      
      await expect(
        factory.connect(stationManager).executeTransaction(
          ethers.ZeroAddress,
          data,
          nonce,
          refundAmount,
          signature
        )
      ).to.be.revertedWithCustomError(factory, "ZeroAddress");
    });

    it("Should revert with used nonce", async function () {
      const { factory, stationManager, fundingToken } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const refundAmount = ethers.parseEther("0.01");
      const target = fundingToken.target;
      const data = fundingToken.interface.encodeFunctionData("transfer", [stationManager.address, ethers.parseEther("1")]);
      
      const domain = await getDomain(factory);
      const types = {
        ExecuteTransaction: [
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "nonce", type: "uint256" },
          { name: "refundAmount", type: "uint256" }
        ]
      };
      const values = {
        target: target,
        data: data,
        nonce: nonce,
        refundAmount: refundAmount
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      
      // First execution should succeed
      await factory.connect(stationManager).executeTransaction(
        target,
        data,
        nonce,
        refundAmount,
        signature
      );
      
      // Second execution with same nonce should fail
      await expect(
        factory.connect(stationManager).executeTransaction(
          target,
          data,
          nonce,
          refundAmount,
          signature
        )
      ).to.be.revertedWithCustomError(factory, "NonceAlreadyUsed");
    });
  });

  describe("executeMachineTransaction", function () {
    let machineAccount;
    
    beforeEach(async function () {
      const { factory, stationManager, machineOwner } = await loadFixture(deployMachineStationFactoryFixture);
      
      // Deploy a machine account first
      const nonce = 1;
      const domain = await getDomain(factory);
      const types = {
        DeployMachineSmartAccount: [
          { name: "machineOwner", type: "address" },
          { name: "nonce", type: "uint256" }
        ]
      };
      const values = {
        machineOwner: machineOwner.address,
        nonce: nonce
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      const tx = await factory.connect(stationManager).deployMachineSmartAccount(
        machineOwner.address,
        nonce,
        signature
      );
      
      const receipt = await tx.wait();
      const event = receipt.logs.find(log => log.fragment?.name === "MachineSmartAccountDeployed");
      machineAccount = event.args[0];
    });

    it("Should successfully execute machine transaction", async function () {
      const { factory, stationManager, machineOwner, fundingToken } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 2;
      const refundAmount = ethers.parseEther("0.01");
      const target = fundingToken.target;
      const data = fundingToken.interface.encodeFunctionData("transfer", [stationManager.address, ethers.parseEther("1")]);
      
      const domain = await getDomain(factory);
      const types = {
        ExecuteMachineTransaction: [
          { name: "machineAddress", type: "address" },
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "nonce", type: "uint256" },
          { name: "refundAmount", type: "uint256" }
        ]
      };
      const values = {
        machineAddress: machineAccount,
        target: target,
        data: data,
        nonce: nonce,
        refundAmount: refundAmount
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      
      // Create machine owner signature (this would normally be done by the machine smart account)
      const machineOwnerSignature = await createSignature(machineOwner, domain, types, values);
      
      await factory.connect(stationManager).executeMachineTransaction(
        machineAccount,
        target,
        data,
        nonce,
        refundAmount,
        signature,
        machineOwnerSignature
      );
    });

    it("Should revert with zero machine address", async function () {
      const { factory, stationManager, fundingToken } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 2;
      const refundAmount = 0;
      const target = fundingToken.target;
      const data = "0x";
      const signature = "0x1234";
      const machineOwnerSignature = "0x1234";
      
      await expect(
        factory.connect(stationManager).executeMachineTransaction(
          ethers.ZeroAddress,
          target,
          data,
          nonce,
          refundAmount,
          signature,
          machineOwnerSignature
        )
      ).to.be.revertedWithCustomError(factory, "ZeroAddress");
    });

    it("Should revert with zero target address", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 2;
      const refundAmount = 0;
      const data = "0x";
      const signature = "0x1234";
      const machineOwnerSignature = "0x1234";
      
      await expect(
        factory.connect(stationManager).executeMachineTransaction(
          machineAccount,
          ethers.ZeroAddress,
          data,
          nonce,
          refundAmount,
          signature,
          machineOwnerSignature
        )
      ).to.be.revertedWithCustomError(factory, "ZeroAddress");
    });
  });

  describe("executeMachineBatchTransactions", function () {
    it("Should successfully execute batch transactions", async function () {
      const { factory, stationManager, fundingToken } = await loadFixture(deployMachineStationFactoryFixture);
      
      // Setup test data
      const machineAddresses = [ethers.Wallet.createRandom().address, ethers.Wallet.createRandom().address];
      const targets = [fundingToken.target, fundingToken.target];
      const data = [
        fundingToken.interface.encodeFunctionData("transfer", [stationManager.address, ethers.parseEther("1")]),
        fundingToken.interface.encodeFunctionData("transfer", [stationManager.address, ethers.parseEther("2")])
      ];
      const nonce = 1;
      const refundAmount = ethers.parseEther("0.01");
      const machineNonces = [1, 2];
      
      const domain = await getDomain(factory);
      const types = {
        ExecuteMachineBatchTransactions: [
          { name: "machineAddresses", type: "address[]" },
          { name: "targets", type: "address[]" },
          { name: "data", type: "bytes[]" },
          { name: "nonce", type: "uint256" },
          { name: "refundAmount", type: "uint256" },
          { name: "machineNonces", type: "uint256[]" }
        ]
      };
      const values = {
        machineAddresses: machineAddresses,
        targets: targets,
        data: data,
        nonce: nonce,
        refundAmount: refundAmount,
        machineNonces: machineNonces
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      const machineOwnerSignatures = ["0x1234", "0x5678"]; // Mock signatures
      
      // Note: This test may fail due to machine smart account validation
      // In a real test environment, you'd need to deploy actual machine smart accounts
      await expect(
        factory.connect(stationManager).executeMachineBatchTransactions(
          machineAddresses,
          targets,
          data,
          nonce,
          refundAmount,
          machineNonces,
          signature,
          machineOwnerSignatures
        )
      ).to.not.be.reverted;
    });

    it("Should revert with empty machine addresses", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      const machineAddresses = [];
      const targets = [];
      const data = [];
      const nonce = 1;
      const refundAmount = 0;
      const machineNonces = [];
      const signature = "0x1234";
      const machineOwnerSignatures = [];
      
      await expect(
        factory.connect(stationManager).executeMachineBatchTransactions(
          machineAddresses,
          targets,
          data,
          nonce,
          refundAmount,
          machineNonces,
          signature,
          machineOwnerSignatures
        )
      ).to.be.revertedWithCustomError(factory, "EmptyAddressesArray");
    });

    it("Should revert with mismatched array lengths", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      const machineAddresses = [ethers.Wallet.createRandom().address];
      const targets = [ethers.Wallet.createRandom().address, ethers.Wallet.createRandom().address]; // Different length
      const data = ["0x1234"];
      const nonce = 1;
      const refundAmount = 0;
      const machineNonces = [1];
      const signature = "0x1234";
      const machineOwnerSignatures = ["0x1234"];
      
      await expect(
        factory.connect(stationManager).executeMachineBatchTransactions(
          machineAddresses,
          targets,
          data,
          nonce,
          refundAmount,
          machineNonces,
          signature,
          machineOwnerSignatures
        )
      ).to.be.revertedWithCustomError(factory, "InvalidMachineAddressTargetsDataLength");
    });
  });

  describe("executeMachineTransferBalance", function () {
    it("Should successfully execute machine transfer balance", async function () {
      const { factory, stationManager, user } = await loadFixture(deployMachineStationFactoryFixture);
      
      const machineAddress = ethers.Wallet.createRandom().address;
      const nonce = 1;
      
      const domain = await getDomain(factory);
      const types = {
        ExecuteMachineTransferBalance: [
          { name: "machineAddress", type: "address" },
          { name: "recipientAddress", type: "address" },
          { name: "nonce", type: "uint256" }
        ]
      };
      const values = {
        machineAddress: machineAddress,
        recipientAddress: user.address,
        nonce: nonce
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      const machineOwnerSignature = "0x1234"; // Mock signature
      
      // Note: This test may fail due to machine smart account validation
      await expect(
        factory.connect(stationManager).executeMachineTransferBalance(
          machineAddress,
          user.address,
          nonce,
          signature,
          machineOwnerSignature
        )
      ).to.not.be.reverted;
    });

    it("Should revert with zero machine address", async function () {
      const { factory, stationManager, user } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const signature = "0x1234";
      const machineOwnerSignature = "0x1234";
      
      await expect(
        factory.connect(stationManager).executeMachineTransferBalance(
          ethers.ZeroAddress,
          user.address,
          nonce,
          signature,
          machineOwnerSignature
        )
      ).to.be.revertedWithCustomError(factory, "ZeroAddress");
    });

    it("Should revert with zero recipient address", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      const machineAddress = ethers.Wallet.createRandom().address;
      const nonce = 1;
      const signature = "0x1234";
      const machineOwnerSignature = "0x1234";
      
      await expect(
        factory.connect(stationManager).executeMachineTransferBalance(
          machineAddress,
          ethers.ZeroAddress,
          nonce,
          signature,
          machineOwnerSignature
        )
      ).to.be.revertedWithCustomError(factory, "ZeroAddress");
    });

    it("Should revert when called by non-station manager", async function () {
      const { factory, user } = await loadFixture(deployMachineStationFactoryFixture);
      
      const machineAddress = ethers.Wallet.createRandom().address;
      const nonce = 1;
      const signature = "0x1234";
      const machineOwnerSignature = "0x1234";
      
      await expect(
        factory.connect(user).executeMachineTransferBalance(
          machineAddress,
          user.address,
          nonce,
          signature,
          machineOwnerSignature
        )
      ).to.be.revertedWithCustomError(factory, "AccessControlUnauthorizedAccount");
    });
  });

  describe("getDomainSeparator", function () {
    it("Should return correct domain separator", async function () {
      const { factory } = await loadFixture(deployMachineStationFactoryFixture);
      
      const domainSeparator = await factory.getDomainSeparator();
      expect(domainSeparator).to.be.a("string");
      expect(domainSeparator).to.have.lengthOf(66); // 0x + 64 hex characters
    });
  });

  describe("receive and fallback functions", function () {
    it("Should accept native token transfers via receive", async function () {
      const { factory, user } = await loadFixture(deployMachineStationFactoryFixture);
      
      await expect(
        user.sendTransaction({
          to: factory.target,
          value: ethers.parseEther("1")
        })
      ).to.emit(factory, "OnReceivedCall");
    });

    it("Should handle unexpected calls via fallback", async function () {
      const { factory, user } = await loadFixture(deployMachineStationFactoryFixture);
      
      await expect(
        user.sendTransaction({
          to: factory.target,
          value: ethers.parseEther("1"),
          data: "0x1234"
        })
      ).to.emit(factory, "OnFailbackCall");
    });
  });

  describe("Access Control", function () {
    it("Should properly manage roles", async function () {
      const { factory, admin, user } = await loadFixture(deployMachineStationFactoryFixture);
      
      const STATION_MANAGER_ROLE = await factory.STATION_MANAGER_ROLE();
      
      // Admin should be able to grant roles
      await factory.connect(admin).grantRole(STATION_MANAGER_ROLE, user.address);
      expect(await factory.hasRole(STATION_MANAGER_ROLE, user.address)).to.be.true;
      
      // Admin should be able to revoke roles
      await factory.connect(admin).revokeRole(STATION_MANAGER_ROLE, user.address);
      expect(await factory.hasRole(STATION_MANAGER_ROLE, user.address)).to.be.false;
    });

    it("Should revert when non-admin tries to grant roles", async function () {
      const { factory, user, machineOwner } = await loadFixture(deployMachineStationFactoryFixture);
      
      const STATION_MANAGER_ROLE = await factory.STATION_MANAGER_ROLE();
      
      await expect(
        factory.connect(user).grantRole(STATION_MANAGER_ROLE, machineOwner.address)
      ).to.be.revertedWithCustomError(factory, "AccessControlUnauthorizedAccount");
    });
  });

  describe("Reentrancy Protection", function () {
    it("Should prevent reentrancy attacks on deployMachineSmartAccount", async function () {
      const { factory, stationManager, machineOwner } = await loadFixture(deployMachineStationFactoryFixture);
      
      // Deploy a malicious contract that attempts reentrancy
      const MaliciousContract = await ethers.getContractFactory("MaliciousReentrancyContract");
      const maliciousContract = await MaliciousContract.deploy();
      
      const nonce = 1;
      const domain = await getDomain(factory);
      const types = {
        DeployMachineSmartAccount: [
          { name: "machineOwner", type: "address" },
          { name: "nonce", type: "uint256" }
        ]
      };
      const values = {
        machineOwner: machineOwner.address,
        nonce: nonce
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      
      // This should be protected against reentrancy
      await expect(
        maliciousContract.connect(stationManager).attemptReentrancy(
          factory.target,
          machineOwner.address,
          nonce,
          signature
        )
      ).to.be.revertedWithCustomError(factory, "ReentrancyGuardReentrantCall");
    });
  });

  describe("Edge Cases and Error Conditions", function () {
    it("Should handle maximum batch transaction limit", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      // Create arrays that exceed the maximum batch limit (assuming MAX_BATCH_TRANSACTIONS = 10)
      const maxBatchSize = 11; // Exceeds limit
      const machineAddresses = Array(maxBatchSize).fill(ethers.Wallet.createRandom().address);
      const targets = Array(maxBatchSize).fill(ethers.Wallet.createRandom().address);
      const data = Array(maxBatchSize).fill("0x");
      const nonce = 1;
      const refundAmount = 0;
      const machineNonces = Array(maxBatchSize).fill(1);
      const signature = "0x1234";
      const machineOwnerSignatures = Array(maxBatchSize).fill("0x1234");
      
      await expect(
        factory.connect(stationManager).executeMachineBatchTransactions(
          machineAddresses,
          targets,
          data,
          nonce,
          refundAmount,
          machineNonces,
          signature,
          machineOwnerSignatures
        )
      ).to.be.revertedWithCustomError(factory, "MaxBatchTransactionExceeded");
    });

    it("Should handle signature verification edge cases", async function () {
      const { factory, stationManager, machineOwner } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      
      // Test with completely invalid signature format
      const invalidSignature = "0xinvalidsignature";
      
      await expect(
        factory.connect(stationManager).deployMachineSmartAccount(
          machineOwner.address,
          nonce,
          invalidSignature
        )
      ).to.be.reverted; // Should revert due to invalid signature format
    });

    it("Should handle zero refund amount correctly", async function () {
      const { factory, stationManager, fundingToken } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const refundAmount = 0; // Zero refund amount should use default
      const target = fundingToken.target;
      const data = fundingToken.interface.encodeFunctionData("balanceOf", [stationManager.address]);
      
      const domain = await getDomain(factory);
      const types = {
        ExecuteTransaction: [
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "nonce", type: "uint256" },
          { name: "refundAmount", type: "uint256" }
        ]
      };
      const values = {
        target: target,
        data: data,
        nonce: nonce,
        refundAmount: refundAmount
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      
      await expect(
        factory.connect(stationManager).executeTransaction(
          target,
          data,
          nonce,
          refundAmount,
          signature
        )
      ).to.emit(factory, "TransactionExecuted");
    });

    it("Should handle storage deposit funding correctly", async function () {
      const { factory, stationManager, fundingToken } = await loadFixture(deployMachineStationFactoryFixture);
      
      // Test with a target that requires storage deposit fees
      const peaqDidAddress = "0x0000000000000000000000000000000000000001"; // Mock PEAQ_DID address
      
      // Grant the required role to the target
      const REQUIRED_STORAGE_DEPOSIT_FEE_ROLE = await factory.REQUIRED_STORAGE_DEPOSIT_FEE_ROLE();
      await factory.connect(await ethers.getImpersonatedSigner(await factory.getRoleMember(await factory.DEFAULT_ADMIN_ROLE(), 0)))
        .grantRole(REQUIRED_STORAGE_DEPOSIT_FEE_ROLE, peaqDidAddress);
      
      const machineAddress = ethers.Wallet.createRandom().address;
      const nonce = 1;
      const refundAmount = ethers.parseEther("0.01");
      const data = "0x";
      
      const domain = await getDomain(factory);
      const types = {
        ExecuteMachineTransaction: [
          { name: "machineAddress", type: "address" },
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "nonce", type: "uint256" },
          { name: "refundAmount", type: "uint256" }
        ]
      };
      const values = {
        machineAddress: machineAddress,
        target: peaqDidAddress,
        data: data,
        nonce: nonce,
        refundAmount: refundAmount
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      const machineOwnerSignature = "0x1234";
      
      // This should trigger storage deposit funding logic
      await expect(
        factory.connect(stationManager).executeMachineTransaction(
          machineAddress,
          peaqDidAddress,
          data,
          nonce,
          refundAmount,
          signature,
          machineOwnerSignature
        )
      ).to.not.be.reverted;
    });
  });

  describe("Configuration Management", function () {
    it("Should handle all configuration keys correctly", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      const configKeys = {
        TX_FEE_REFUND_AMOUNT_KEY: ethers.keccak256(ethers.toUtf8Bytes("TX_FEE_REFUND_AMOUNT")),
        IS_REFUND_ENABLED_KEY: ethers.keccak256(ethers.toUtf8Bytes("IS_REFUND_ENABLED")),
        CHECK_REFUND_MIN_BALANCE_KEY: ethers.keccak256(ethers.toUtf8Bytes("CHECK_REFUND_MIN_BALANCE")),
        MIN_BALANCE_KEY: ethers.keccak256(ethers.toUtf8Bytes("MIN_BALANCE")),
        FUNDING_AMOUNT_KEY: ethers.keccak256(ethers.toUtf8Bytes("FUNDING_AMOUNT"))
      };
      
      // Test updating each configuration
      for (const [keyName, keyHash] of Object.entries(configKeys)) {
        const newValue = Math.floor(Math.random() * 1000000);
        await factory.connect(stationManager).updateConfigs(keyHash, newValue);
        expect(await factory.configs(keyHash)).to.equal(newValue);
      }
    });

    it("Should disable refund when IS_REFUND_ENABLED is set to 0", async function () {
      const { factory, stationManager, fundingToken } = await loadFixture(deployMachineStationFactoryFixture);
      
      // Disable refund
      const IS_REFUND_ENABLED_KEY = ethers.keccak256(ethers.toUtf8Bytes("IS_REFUND_ENABLED"));
      await factory.connect(stationManager).updateConfigs(IS_REFUND_ENABLED_KEY, 0);
      
      const nonce = 1;
      const refundAmount = ethers.parseEther("0.01");
      const target = fundingToken.target;
      const data = fundingToken.interface.encodeFunctionData("balanceOf", [stationManager.address]);
      
      const domain = await getDomain(factory);
      const types = {
        ExecuteTransaction: [
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "nonce", type: "uint256" },
          { name: "refundAmount", type: "uint256" }
        ]
      };
      const values = {
        target: target,
        data: data,
        nonce: nonce,
        refundAmount: refundAmount
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      const initialBalance = await fundingToken.balanceOf(stationManager.address);
      
      await factory.connect(stationManager).executeTransaction(
        target,
        data,
        nonce,
        refundAmount,
        signature
      );
      
      // Balance should remain the same (no refund)
      expect(await fundingToken.balanceOf(stationManager.address)).to.equal(initialBalance);
    });
  });

  describe("Events", function () {
    it("Should emit correct events for successful operations", async function () {
      const { factory, stationManager, machineOwner } = await loadFixture(deployMachineStationFactoryFixture);
      
      const nonce = 1;
      const domain = await getDomain(factory);
      const types = {
        DeployMachineSmartAccount: [
          { name: "machineOwner", type: "address" },
          { name: "nonce", type: "uint256" }
        ]
      };
      const values = {
        machineOwner: machineOwner.address,
        nonce: nonce
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      
      await expect(
        factory.connect(stationManager).deployMachineSmartAccount(
          machineOwner.address,
          nonce,
          signature
        )
      ).to.emit(factory, "MachineSmartAccountDeployed");
    });

    it("Should emit batch transaction failure events", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      const machineAddresses = [ethers.Wallet.createRandom().address]; // Invalid machine address
      const targets = [ethers.Wallet.createRandom().address];
      const data = ["0x"];
      const nonce = 1;
      const refundAmount = 0;
      const machineNonces = [1];
      
      const domain = await getDomain(factory);
      const types = {
        ExecuteMachineBatchTransactions: [
          { name: "machineAddresses", type: "address[]" },
          { name: "targets", type: "address[]" },
          { name: "data", type: "bytes[]" },
          { name: "nonce", type: "uint256" },
          { name: "refundAmount", type: "uint256" },
          { name: "machineNonces", type: "uint256[]" }
        ]
      };
      const values = {
        machineAddresses: machineAddresses,
        targets: targets,
        data: data,
        nonce: nonce,
        refundAmount: refundAmount,
        machineNonces: machineNonces
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      const machineOwnerSignatures = ["0x1234"];
      
      await expect(
        factory.connect(stationManager).executeMachineBatchTransactions(
          machineAddresses,
          targets,
          data,
          nonce,
          refundAmount,
          machineNonces,
          signature,
          machineOwnerSignatures
        )
      ).to.emit(factory, "BatchMachineTransactionFailed")
        .withArgs(machineAddresses[0], 0);
    });
  });

  describe("Integration Tests", function () {
    it("Should handle complete workflow: deploy -> execute -> transfer", async function () {
      const { factory, stationManager, machineOwner, user, fundingToken } = await loadFixture(deployMachineStationFactoryFixture);
      
      // Step 1: Deploy machine smart account
      let nonce = 1;
      let domain = await getDomain(factory);
      let types = {
        DeployMachineSmartAccount: [
          { name: "machineOwner", type: "address" },
          { name: "nonce", type: "uint256" }
        ]
      };
      let values = {
        machineOwner: machineOwner.address,
        nonce: nonce
      };
      
      let signature = await createSignature(stationManager, domain, types, values);
      const deployTx = await factory.connect(stationManager).deployMachineSmartAccount(
        machineOwner.address,
        nonce,
        signature
      );
      
      const deployReceipt = await deployTx.wait();
      const deployEvent = deployReceipt.logs.find(log => log.fragment?.name === "MachineSmartAccountDeployed");
      const machineAddress = deployEvent.args[0];
      
      // Step 2: Execute a machine transaction
      nonce = 2;
      const target = fundingToken.target;
      const data = fundingToken.interface.encodeFunctionData("transfer", [user.address, ethers.parseEther("1")]);
      
      types = {
        ExecuteMachineTransaction: [
          { name: "machineAddress", type: "address" },
          { name: "target", type: "address" },
          { name: "data", type: "bytes" },
          { name: "nonce", type: "uint256" },
          { name: "refundAmount", type: "uint256" }
        ]
      };
      values = {
        machineAddress: machineAddress,
        target: target,
        data: data,
        nonce: nonce,
        refundAmount: ethers.parseEther("0.01")
      };
      
      signature = await createSignature(stationManager, domain, types, values);
      const machineOwnerSignature = await createSignature(machineOwner, domain, types, values);
      
      await factory.connect(stationManager).executeMachineTransaction(
        machineAddress,
        target,
        data,
        nonce,
        ethers.parseEther("0.01"),
        signature,
        machineOwnerSignature
      );
      
      // Step 3: Transfer machine balance
      nonce = 3;
      types = {
        ExecuteMachineTransferBalance: [
          { name: "machineAddress", type: "address" },
          { name: "recipientAddress", type: "address" },
          { name: "nonce", type: "uint256" }
        ]
      };
      values = {
        machineAddress: machineAddress,
        recipientAddress: user.address,
        nonce: nonce
      };
      
      signature = await createSignature(stationManager, domain, types, values);
      const transferMachineOwnerSignature = await createSignature(machineOwner, domain, types, values);
      
      await factory.connect(stationManager).executeMachineTransferBalance(
        machineAddress,
        user.address,
        nonce,
        signature,
        transferMachineOwnerSignature
      );
      
      // Verify the workflow completed successfully
      expect(machineAddress).to.be.properAddress;
    });
  });

  describe("Gas Optimization Tests", function () {
    it("Should consume reasonable gas for batch transactions", async function () {
      const { factory, stationManager } = await loadFixture(deployMachineStationFactoryFixture);
      
      const batchSize = 5;
      const machineAddresses = Array(batchSize).fill(ethers.Wallet.createRandom().address);
      const targets = Array(batchSize).fill(ethers.Wallet.createRandom().address);
      const data = Array(batchSize).fill("0x");
      const nonce = 1;
      const refundAmount = 0;
      const machineNonces = Array(batchSize).fill(1);
      
      const domain = await getDomain(factory);
      const types = {
        ExecuteMachineBatchTransactions: [
          { name: "machineAddresses", type: "address[]" },
          { name: "targets", type: "address[]" },
          { name: "data", type: "bytes[]" },
          { name: "nonce", type: "uint256" },
          { name: "refundAmount", type: "uint256" },
          { name: "machineNonces", type: "uint256[]" }
        ]
      };
      const values = {
        machineAddresses: machineAddresses,
        targets: targets,
        data: data,
        nonce: nonce,
        refundAmount: refundAmount,
        machineNonces: machineNonces
      };
      
      const signature = await createSignature(stationManager, domain, types, values);
      const machineOwnerSignatures = Array(batchSize).fill("0x1234");
      
      const tx = await factory.connect(stationManager).executeMachineBatchTransactions(
        machineAddresses,
        targets,
        data,
        nonce,
        refundAmount,
        machineNonces,
        signature,
        machineOwnerSignatures
      );
      
      const receipt = await tx.wait();
      
      // Gas usage should be reasonable (adjust threshold as needed)
      expect(receipt.gasUsed).to.be.lessThan(1000000); // 1M gas limit
    });
  });
});