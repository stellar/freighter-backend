import * as StellarSdk from "stellar-sdk";
import "@blockaid/client";
import {
  getDevServer,
  muxedContractFixture,
  queryMockResponse,
  pubKey,
  TEST_SOROBAN_TX,
  testLogger,
} from "../helper/test-helper";
import { transformAccountHistory } from "../service/mercury/helpers/transformers";
import { query } from "../service/mercury/queries";
import { defaultBenignResponse } from "../service/blockaid/helpers/addScanResults";
import { Networks } from "stellar-sdk-next";
import { ERROR } from "../helper/error";
import * as StellarHelpers from "../helper/stellar";
import * as OnrampHelpers from "../helper/onramp";
import * as HorizonRpcHelpers from "../helper/horizon-rpc";

jest.mock("@blockaid/client", () => {
  return class Blockaid {
    tokenBulk = {
      scan: (asset: { tokens: string[]; chain: string }) => {
        const res: { [key: string]: any } = {};
        asset.tokens.forEach((address) => {
          if (
            address ===
            "TST-CDP3XWJ4ZN222LKYBMWIY3GYXZYX3KA6WVNDS6V7WKXSYWLAEMYW7DTZ"
          ) {
            throw Error("ERROR");
          }

          if (
            address ===
            "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56"
          ) {
            res[address] = {
              result_type: "Malicious",
              malicious_score: 1,
            };
            return;
          }

          res[address] = {
            result_type: "Benign",
            malicious_score: 0,
          };
        });

        return Promise.resolve({ results: res });
      },
    };
    token = {
      scan: ({ address }: { address: string }) => {
        if (
          address ===
          "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56"
        ) {
          return Promise.resolve({
            result_type: "Malicious",
            malicious_score: 1,
          });
        }

        return Promise.resolve({
          result_type: "Benign",
          malicious_score: 0,
        });
      },
      report: () => Promise.resolve(999),
    };
    stellar = {
      transaction: {
        scan: () => ({
          withResponse: () =>
            Promise.resolve({
              data: {
                simulation: {
                  status: "Success",
                  assets_diffs: {},
                  exposures: {},
                  ownership_diffs: {},
                  address_details: [],
                  account_summary: [],
                },
                validation: {
                  status: "Success",
                  result_type: "Benign",
                  description: "",
                  reason: "",
                  classification: "",
                  features: [],
                },
              },
              response: {
                status: 200,
                statusText: "OK",
                headers: {
                  get: () => ({
                    "x-request-id": "1214",
                  }),
                  "x-request-id": "1214",
                },
                bodyUsed: true,
                ok: true,
                redirected: false,
                type: "basic",
                url: "https://api.blockaid.io/v0/stellar/transaction/scan",
              },
            }),
        }),
        report: () => Promise.resolve(999),
      },
    };
  };
});

describe("initApiServer boot-time validation", () => {
  it.each([
    ["whitespace-only", "   "],
    ["empty list separators", ", , ,"],
  ])(
    "throws when FREIGHTER_TRUST_PROXY_RANGE is %s",
    async (_label, badRange) => {
      await expect(
        getDevServer(
          undefined,
          undefined,
          undefined,
          undefined,
          true,
          badRange,
        ),
      ).rejects.toThrow(/FREIGHTER_TRUST_PROXY_RANGE/);
    },
  );
});

describe("API routes", () => {
  describe("/account-history/:pubKey", () => {
    it("can fetch an account history for a pub key", async () => {
      const server = await getDevServer();
      const response = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-history/${pubKey}?network=TESTNET&soroban_rpc_url=rpc_url`,
      );
      const data = await response.json();
      expect(response.status).toEqual(200);
      expect(data).toMatchObject(
        transformAccountHistory(
          {
            data: queryMockResponse[query.getAccountHistory],
          } as any,
          "TESTNET",
        ),
      );
      await server.close();
    });

    it("rejects requests for non strings that are not pub keys", async () => {
      const notPubkey = "newp";
      const server = await getDevServer();
      const response = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-history/${notPubkey}`,
      );
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("includes failed tx's in stellar-sdk operations", async () => {
      const fetchAccountHistorySpy = jest.spyOn(
        HorizonRpcHelpers,
        "fetchAccountHistory",
      );
      const server = await getDevServer(
        undefined,
        undefined,
        undefined,
        undefined,
        false,
      );
      await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-history/${pubKey}?network=TESTNET&is_failed_included=true`,
      );

      expect(fetchAccountHistorySpy.mock.calls[0][2]).toEqual(true);
      await server.close();
    });
  });
  describe("/token-details/:contractId", () => {
    it("can fetch token details for a contract ID with pub_key", async () => {
      const contractId =
        "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP";
      const server = await getDevServer();
      const response = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/token-details/${contractId}?network=TESTNET&pub_key=${pubKey}`,
      );
      expect(response.status).toEqual(200);
      await server.close();
    });

    it("can fetch token details with balance when should_fetch_balance=true", async () => {
      const contractId =
        "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP";
      const server = await getDevServer();
      const response = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/token-details/${contractId}?network=TESTNET&pub_key=${pubKey}&should_fetch_balance=true`,
      );
      expect(response.status).toEqual(200);
      await server.close();
    });

    it("uses redis cache for static token details when should_fetch_balance=false", async () => {
      const contractId =
        "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP";
      const server = await getDevServer();

      // First request should cache the static details
      const response1 = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/token-details/${contractId}?network=TESTNET&pub_key=${pubKey}`,
      );
      const data1 = await response1.json();
      expect(response1.status).toEqual(200);

      // Second request should use cached data
      const response2 = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/token-details/${contractId}?network=TESTNET&pub_key=${pubKey}`,
      );
      const data2 = await response2.json();
      expect(response2.status).toEqual(200);

      // Both responses should match
      expect(data1).toEqual(data2);

      await server.close();
    });

    it("should return balance with token details", async () => {
      const contractId =
        "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP";
      const server = await getDevServer();

      // First request should cache the static details
      const response1 = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/token-details/${contractId}?network=TESTNET&pub_key=${pubKey}&should_fetch_balance=true`,
      );
      const data1 = await response1.json();
      expect(response1.status).toEqual(200);

      expect(data1.balance).toBe("1000000");

      await server.close();
    });

    it("rejects requests for invalid contract IDs", async () => {
      const invalidContractId = "invalid";
      const server = await getDevServer();
      const response = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/token-details/${invalidContractId}?network=TESTNET&pub_key=${pubKey}`,
      );
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("rejects requests without pub_key parameter", async () => {
      const contractId =
        "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP";
      const server = await getDevServer();
      const response = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/token-details/${contractId}?network=TESTNET`,
      );
      expect(response.status).toEqual(400);
      await server.close();
    });
  });

  describe("/account-balances/:pubKey", () => {
    it("can fetch account balances for a pub key & contract IDs", async () => {
      const server = await getDevServer();
      const response = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-balances/${pubKey}?contract_ids=CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP&network=TESTNET`,
      );
      expect(response.status).toEqual(200);
      await server.close();
    });

    it("can fetch account balances for a pub key & multiple contract IDs", async () => {
      const contractIds = [
        "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP",
        "CBGTG7XFRY3L6OKAUTR6KGDKUXUQBX3YDJ3QFDYTGVMOM7VV4O7NCODG",
      ];
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-balances/${pubKey}`,
      );
      url.searchParams.append("network", "TESTNET");
      for (const id of contractIds) {
        url.searchParams.append("contract_ids", id);
      }
      const response = await fetch(url.href);
      expect(response.status).toEqual(200);
      await server.close();
    });

    it("rejects if any contract ID is not valid", async () => {
      const params = {
        contract_ids: [
          "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP",
          "newp",
        ],
      };
      const server = await getDevServer();
      const response = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-balances/${pubKey}?${new URLSearchParams(
          params as any,
        )}`,
      );
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("rejects requests for non strings that are not pub keys", async () => {
      const notPubkey = "newp";
      const server = await getDevServer();
      const response = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-balances/${notPubkey}?contract_ids=CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP`,
      );
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("rejects requests with bad contract IDs query param", async () => {
      const notContractId = "newp";
      const server = await getDevServer();
      const response = await fetch(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-balances/${pubKey}?contract_ids=${notContractId}`,
      );
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("adds scanned status on Pubnet", async () => {
      const contractIds = [
        "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP",
        "CBGTG7XFRY3L6OKAUTR6KGDKUXUQBX3YDJ3QFDYTGVMOM7VV4O7NCODG",
      ];
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-balances/${pubKey}`,
      );
      url.searchParams.append("network", "PUBLIC");
      for (const id of contractIds) {
        url.searchParams.append("contract_ids", id);
      }
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(
        data.balances[
          "BLND:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56"
        ].blockaidData.result_type,
      ).toEqual("Malicious");
      expect(
        data.balances[
          "TST:CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP"
        ].blockaidData.result_type,
      ).toEqual("Benign");
      await server.close();
    });
    it("skips scanned status on Pubnet", async () => {
      const contractIds = [
        "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP",
        "CBGTG7XFRY3L6OKAUTR6KGDKUXUQBX3YDJ3QFDYTGVMOM7VV4O7NCODG",
      ];
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-balances/${pubKey}`,
      );
      url.searchParams.append("network", "PUBLIC");
      for (const id of contractIds) {
        url.searchParams.append("contract_ids", id);
      }
      url.searchParams.append("should_skip_scan", "true");
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(
        data.balances[
          "BLND:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56"
        ].blockaidData.result_type,
      ).toEqual("Benign");
      expect(
        data.balances[
          "TST:CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP"
        ].blockaidData.result_type,
      ).toEqual("Benign");
      await server.close();
    });
    it("doesn't check scanned status on Testnet", async () => {
      const contractIds = [
        "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP",
        "CBGTG7XFRY3L6OKAUTR6KGDKUXUQBX3YDJ3QFDYTGVMOM7VV4O7NCODG",
      ];
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-balances/${pubKey}`,
      );
      url.searchParams.append("network", "TESTNET");
      for (const id of contractIds) {
        url.searchParams.append("contract_ids", id);
      }
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(
        data.balances[
          "BLND:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56"
        ].blockaidData.result_type,
      ).toEqual("Benign");
      await server.close();
    });
    it("defaults to not malicious on scan status error", async () => {
      const contractIds = [
        "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP",
        "CBGTG7XFRY3L6OKAUTR6KGDKUXUQBX3YDJ3QFDYTGVMOM7VV4O7NCODG",
        "CDP3XWJ4ZN222LKYBMWIY3GYXZYX3KA6WVNDS6V7WKXSYWLAEMYW7DTZ",
      ];
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/account-balances/${pubKey}`,
      );
      url.searchParams.append("network", "PUBLIC");
      for (const id of contractIds) {
        url.searchParams.append("contract_ids", id);
      }
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(
        data.balances[
          "TST:CDP3XWJ4ZN222LKYBMWIY3GYXZYX3KA6WVNDS6V7WKXSYWLAEMYW7DTZ"
        ].blockaidData.result_type,
      ).toEqual("Benign");
      await server.close();
    });
  });
  describe("/scan-asset-bulk", () => {
    it("can scan assets in bulk", async () => {
      const asset_ids = [
        "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
        "FOO-CDP3XWJ4ZN222LKYBMWIY3GYXZYX3KA6WVNDS6V7WKXSYWLAEMYW7DTZ",
      ];
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/scan-asset-bulk`,
      );
      url.searchParams.append("network", "PUBLIC");
      for (const id of asset_ids) {
        url.searchParams.append("asset_ids", id);
      }
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(
        data.data.results[
          "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56"
        ],
      ).toEqual({
        result_type: "Malicious",
        malicious_score: 1,
      });
      expect(
        data.data.results[
          "FOO-CDP3XWJ4ZN222LKYBMWIY3GYXZYX3KA6WVNDS6V7WKXSYWLAEMYW7DTZ"
        ],
      ).toEqual({
        result_type: "Benign",
        malicious_score: 0,
      });
      await server.close();
    });
    it("does not scan assets when config is disabled", async () => {
      const asset_ids = [
        "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
        "FOO-CDP3XWJ4ZN222LKYBMWIY3GYXZYX3KA6WVNDS6V7WKXSYWLAEMYW7DTZ",
      ];
      const server = await getDevServer({
        useBlockaidAssetScanning: false,
        useBlockaidDappScanning: false,
        useBlockaidTxScanning: false,
        useBlockaidAssetWarningReporting: true,
        useBlockaidTransactionWarningReporting: true,
      });
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/scan-asset-bulk`,
      );
      url.searchParams.append("network", "PUBLIC");
      for (const id of asset_ids) {
        url.searchParams.append("asset_ids", id);
      }
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(
        data.data.results[
          "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56"
        ],
      ).toEqual({
        ...defaultBenignResponse,
      });
      expect(
        data.data.results[
          "FOO-CDP3XWJ4ZN222LKYBMWIY3GYXZYX3KA6WVNDS6V7WKXSYWLAEMYW7DTZ"
        ],
      ).toEqual({
        ...defaultBenignResponse,
      });
      await server.close();
    });
  });
  describe("/scan-asset", () => {
    it("can scan an asset", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/scan-asset`,
      );
      url.searchParams.append(
        "address",
        "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
      );
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data.data).toEqual({
        result_type: "Malicious",
        malicious_score: 1,
      });
      await server.close();
    });
    it("does not scan an asset when config is disabled", async () => {
      const server = await getDevServer({
        useBlockaidAssetScanning: false,
        useBlockaidDappScanning: false,
        useBlockaidTxScanning: false,
        useBlockaidAssetWarningReporting: true,
        useBlockaidTransactionWarningReporting: true,
      });
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/scan-asset`,
      );
      url.searchParams.append(
        "address",
        "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
      );
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data.data).toEqual({
        ...defaultBenignResponse,
        address:
          "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
      });
      await server.close();
    });
  });
  describe("/scan-tx", () => {
    it("can scan a tx", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/scan-tx`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tx_xdr: TEST_SOROBAN_TX,
          network: "PUBLIC",
          url: "https://example.com",
        }),
      };
      const response = await fetch(url.href, options);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data.data).toEqual({
        simulation: {
          status: "Success",
          assets_diffs: {},
          exposures: {},
          ownership_diffs: {},
          address_details: [],
          account_summary: [],
        },
        validation: {
          status: "Success",
          result_type: "Benign",
          description: "",
          reason: "",
          classification: "",
          features: [],
        },
        request_id: {
          "x-request-id": "1214",
        },
      });
      await server.close();
    });
    it("does not scan a tx when config is disabled", async () => {
      const server = await getDevServer({
        useBlockaidAssetScanning: false,
        useBlockaidDappScanning: false,
        useBlockaidTxScanning: false,
        useBlockaidAssetWarningReporting: true,
        useBlockaidTransactionWarningReporting: true,
      });
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/scan-tx`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tx_xdr: TEST_SOROBAN_TX,
          network: "PUBLIC",
          url: "https://example.com",
        }),
      };
      const response = await fetch(url.href, options);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data).toEqual({
        data: null,
        error: ERROR.SCAN_TX_DISABLED,
      });
      await server.close();
    });
  });
  describe("/report-asset-warning", () => {
    it("can report an asset warning", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/report-asset-warning`,
      );
      url.searchParams.append(
        "address",
        "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
      );
      url.searchParams.append("details", "foo");
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data.data).toEqual(999);
      await server.close();
    });
    it("does not report an asset warning when config is disabled", async () => {
      const server = await getDevServer({
        useBlockaidAssetScanning: false,
        useBlockaidDappScanning: false,
        useBlockaidTxScanning: false,
        useBlockaidAssetWarningReporting: false,
        useBlockaidTransactionWarningReporting: true,
      });
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/report-asset-warning`,
      );
      url.searchParams.append(
        "address",
        "BLND-GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
      );
      url.searchParams.append("details", "foo");
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data).toEqual({
        error: ERROR.REPORT_ASSET_DISABLED,
      });
      await server.close();
    });
  });
  describe("/report-transaction-warning", () => {
    it("can report a transaction warning", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/report-transaction-warning`,
      );
      url.searchParams.append("details", "foo");
      url.searchParams.append("request_id", "baz");
      url.searchParams.append("event", "should_be_malicious");
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data.data).toEqual(999);
      await server.close();
    });
    it("does not report an trandaction warning when config is disabled", async () => {
      const server = await getDevServer({
        useBlockaidAssetScanning: false,
        useBlockaidDappScanning: false,
        useBlockaidTxScanning: false,
        useBlockaidAssetWarningReporting: true,
        useBlockaidTransactionWarningReporting: false,
      });
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/report-transaction-warning`,
      );
      url.searchParams.append("details", "foo");
      url.searchParams.append("request_id", "baz");
      url.searchParams.append("event", "should_be_malicious");
      const response = await fetch(url.href);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data).toEqual({
        error: ERROR.REPORT_TRANSACTION_DISABLED,
      });
      await server.close();
    });
  });
  describe("/token-prices", () => {
    it("accepts valid token strings in code:issuer format", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${(server?.server?.address() as any).port}/api/v1/token-prices`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokens: [
            // Test Alphanumeric 4 cases (1-4 chars)
            "USD:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
            "BTC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
            "a:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
            "Ab1z:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
            // Test Alphanumeric 12 cases (5-12 chars)
            "USDC123:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
            "abcde12345AB:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
          ],
        }),
      };
      const response = await fetch(url.href, options);
      expect(response.status).toEqual(200);
      await server.close();
    });

    it("accepts XLM as a valid token", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${(server?.server?.address() as any).port}/api/v1/token-prices`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokens: ["XLM"],
        }),
      };
      const response = await fetch(url.href, options);
      expect(response.status).toEqual(200);
      await server.close();
    });

    it("accepts 'native' as a valid token", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${(server?.server?.address() as any).port}/api/v1/token-prices`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokens: ["native"],
        }),
      };
      const response = await fetch(url.href, options);
      expect(response.status).toEqual(200);
      await server.close();
    });

    it("rejects invalid token format", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${(server?.server?.address() as any).port}/api/v1/token-prices`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokens: ["invalid-token"], // Contains invalid character '-'
        }),
      };
      const response = await fetch(url.href, options);
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("rejects tokens with invalid issuer public key", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${(server?.server?.address() as any).port}/api/v1/token-prices`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokens: ["USDC:invalid-public-key"],
        }),
      };
      const response = await fetch(url.href, options);
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("rejects tokens with invalid asset code length", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${(server?.server?.address() as any).port}/api/v1/token-prices`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokens: [
            // Too long (> 12 chars)
            `TOOLONGASSETCDE:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`,
            // Empty code
            `:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`,
            // Invalid length (between 4 and 5 chars)
            `ABCD1:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`,
          ],
        }),
      };
      const response = await fetch(url.href, options);
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("rejects tokens with invalid asset code characters", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${(server?.server?.address() as any).port}/api/v1/token-prices`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokens: [
            // Contains special character
            `USD$:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`,
            // Contains space
            `US D:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`,
            // Contains unicode
            `USD€:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`,
          ],
        }),
      };
      const response = await fetch(url.href, options);
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("rejects empty token array", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${(server?.server?.address() as any).port}/api/v1/token-prices`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokens: [],
        }),
      };
      const response = await fetch(url.href, options);
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("rejects arrays larger than 1000 tokens", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${(server?.server?.address() as any).port}/api/v1/token-prices`,
      );

      // Create array of 101 valid tokens
      const tokens = Array(1001).fill(
        "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      );

      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ tokens }),
      };
      const response = await fetch(url.href, options);
      expect(response.status).toEqual(400);
      await server.close();
    });

    it("rejects if any token in the array is invalid", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${(server?.server?.address() as any).port}/api/v1/token-prices`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tokens: [
            "USD:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", // valid
            "invalid-token", // invalid format
            "XLM", // valid
          ],
        }),
      };
      const response = await fetch(url.href, options);
      expect(response.status).toEqual(400);
      await server.close();
    });
  });
  describe("/submit-tx", () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("can submit a transaction", async () => {
      jest
        .spyOn(HorizonRpcHelpers, "submitTransaction")
        .mockResolvedValue({ data: { hash: "tx-hash" }, error: null } as any);

      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/submit-tx`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          signed_xdr: TEST_SOROBAN_TX,
          network_passphrase: Networks.TESTNET,
        }),
      };
      const response = await fetch(url.href, options);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data).toEqual({ hash: "tx-hash" });
      await server.close();
    });
  });
  describe("/simulate-tx", () => {
    const simResponse = "simulated xdr";
    const preparedTransaction = "assembled tx xdr";

    beforeEach(() => {
      jest
        .spyOn(StellarHelpers, "getSdk")
        .mockImplementation((_networkPassphrase: Networks) => {
          return {
            TransactionBuilder: {
              fromXdr: (_xdr: string, _networkPassphrase: string) => "",
            },
            rpc: {
              Server: class Server {
                constructor(_url: string) {}
                simulateTransaction = (_tx: string) => simResponse;
              },
              assembleTransaction: (
                _tx: string,
                _simulateTransaction: StellarSdk.rpc.Api.SimulateTransactionResponse,
              ) => {
                return {
                  build: () => {
                    return {
                      toXdr: () => preparedTransaction,
                    };
                  },
                };
              },
            },
          } as any;
        });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("can simulate a transaction", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/simulate-tx`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          xdr: TEST_SOROBAN_TX,
          network_passphrase: Networks.TESTNET,
        }),
      };
      const response = await fetch(url.href, options);
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data.simulationResponse).toEqual(simResponse);
      expect(data.preparedTransaction).toEqual(preparedTransaction);
      await server.close();
    });

    it("returns an error for an unknown network passphrase", async () => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/simulate-tx`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          xdr: TEST_SOROBAN_TX,
          network_passphrase: "unknown-passphrase",
        }),
      };
      const response = await fetch(url.href, options);

      expect(response.status).toEqual(400);
      await server.close();
    });

    it("can fetch an onramp token and binds it to the forwarded client IP", async () => {
      const fetchSpy = jest
        .spyOn(OnrampHelpers, "fetchOnrampSessionToken")
        .mockReturnValueOnce(
          Promise.resolve({
            data: {
              token: "token",
            },
            error: null,
          }),
        );

      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/onramp/token`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.42",
        },
        body: JSON.stringify({
          address: "GFOO",
        }),
      };
      const response = await fetch(url.href, options);
      const resJson = await response.json();

      expect(response.status).toEqual(200);
      expect(resJson.data.token).toEqual("token");
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          address: "GFOO",
          clientIp: "203.0.113.42",
        }),
      );
      await server.close();
    });
    it("fails closed with 400 when client IP resolves to an internal address", async () => {
      const fetchSpy = jest.spyOn(OnrampHelpers, "fetchOnrampSessionToken");

      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/onramp/token`,
      );
      // No X-Forwarded-For — request.ip resolves to loopback and we refuse
      // rather than mint an unbound Coinbase session.
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          address: "GFOO",
        }),
      };
      const response = await fetch(url.href, options);
      const resJson = await response.json();

      expect(response.status).toEqual(400);
      expect(resJson.error).toMatch(/client IP/i);
      expect(fetchSpy).not.toHaveBeenCalled();
      await server.close();
    });
    it("does not fetch a token without Coinbase config", async () => {
      jest.spyOn(OnrampHelpers, "fetchOnrampSessionToken").mockReturnValueOnce(
        Promise.resolve({
          data: {
            token: "token",
          },
          error: null,
        }),
      );

      const server = await getDevServer(undefined, {
        coinbaseApiKey: "",
        coinbaseApiSecret: "",
      });
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/onramp/token`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          address: "GFOO",
        }),
      };
      const response = await fetch(url.href, options);
      const resJson = await response.json();

      expect(response.status).toEqual(400);
      expect(resJson.data).toEqual(undefined);
      expect(resJson.error).toEqual("Coinbase config not set");
      await server.close();
    });
    it("does not fetch a token if it is unable to generate the token", async () => {
      jest.spyOn(OnrampHelpers, "generateJWT").mockImplementation(() => {
        throw new Error("JWT generation failed");
      });

      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/onramp/token`,
      );
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.42",
        },
        body: JSON.stringify({
          address: "GFOO",
        }),
      };
      const response = await fetch(url.href, options);
      const resJson = await response.json();

      expect(response.status).toEqual(400);
      expect(resJson.data).toEqual(undefined);
      expect(resJson.error).toEqual(
        "Unable to retrieve token: Error: JWT generation failed",
      );
      await server.close();
    });

    describe("origin allowlist", () => {
      const CHROME_ORIGIN =
        "chrome-extension://bcacfldlkkdogcmkkibnjlakofdplcbk";
      const CHROME_BETA_ORIGIN =
        "chrome-extension://kcigoalhjaghfigblagmiopnefgenfjb";
      const FIREFOX_ORIGIN =
        "moz-extension://3f1c2b4a-9d8e-4f7a-b6c5-1a2b3c4d5e6f";

      const preflight = async (origin: string, path = "/onramp/token") => {
        const server = await getDevServer();
        try {
          const url = `http://localhost:${(server?.server?.address() as any).port}/api/v1${path}`;
          const response = await fetch(url, {
            method: "OPTIONS",
            headers: {
              Origin: origin,
              "Access-Control-Request-Method": "POST",
              "Access-Control-Request-Headers": "content-type",
            },
          });
          return response.headers.get("access-control-allow-origin");
        } finally {
          await server.close();
        }
      };

      const mint = async (origin?: string, path = "/onramp/token") => {
        const fetchSpy = jest
          .spyOn(OnrampHelpers, "fetchOnrampSessionToken")
          .mockResolvedValue({ data: { token: "token" }, error: null });
        let server: Awaited<ReturnType<typeof getDevServer>> | undefined;
        try {
          server = await getDevServer();
          const url = `http://localhost:${(server?.server?.address() as any).port}/api/v1${path}`;
          const response = await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Forwarded-For": "203.0.113.42",
              ...(origin ? { Origin: origin } : {}),
            },
            body: JSON.stringify({ address: "GFOO" }),
          });
          return {
            status: response.status,
            called: fetchSpy.mock.calls.length > 0,
          };
        } finally {
          await server?.close();
          fetchSpy.mockRestore();
        }
      };

      it("does not grant CORS to an arbitrary website", async () => {
        expect(await preflight("https://evil.example")).toBeNull();
      });

      it("grants CORS to the Chrome and Firefox extension origins", async () => {
        expect(await preflight(CHROME_ORIGIN)).toEqual(CHROME_ORIGIN);
        expect(await preflight(FIREFOX_ORIGIN)).toEqual(FIREFOX_ORIGIN);
      });

      it("keeps wildcard CORS on other routes", async () => {
        expect(await preflight("https://evil.example", "/ping")).toEqual("*");
      });

      it("returns 403 without calling Coinbase for a disallowed origin", async () => {
        const warnSpy = jest.spyOn(testLogger, "warn");
        try {
          expect(await mint("https://evil.example")).toEqual({
            status: 403,
            called: false,
          });
          expect(warnSpy).toHaveBeenCalledWith(
            expect.objectContaining({ origin: "https://evil.example" }),
            expect.stringMatching(/coinbase/i),
          );
        } finally {
          warnSpy.mockRestore();
        }
      });

      // Fastify decodes %74 to "t" and routes here, but the CORS delegator compares
      // the raw URL and falls back to "*"; the handler's Origin check must still block it.
      it("returns 403 for a disallowed origin on a percent-encoded path", async () => {
        expect(await mint("https://evil.example", "/onramp/%74oken")).toEqual({
          status: 403,
          called: false,
        });
      });

      it("returns 403 for origins that only resemble an extension", async () => {
        for (const origin of [
          "https://chrome-extension.example",
          "chrome-extension://not-a-real-id",
          `${CHROME_ORIGIN}.evil.example`,
        ]) {
          expect(await mint(origin)).toEqual({ status: 403, called: false });
        }
      });

      it("allows extension origins and requests with no Origin (mobile)", async () => {
        expect((await mint(CHROME_ORIGIN)).status).toEqual(200);
        expect((await mint(CHROME_BETA_ORIGIN)).status).toEqual(200);
        expect((await mint(FIREFOX_ORIGIN)).status).toEqual(200);
        expect((await mint()).status).toEqual(200);
      });
    });
  });

  describe("rate limit key", () => {
    const send = async (xff: string, method = "GET", path = "/ping") => {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": xff,
        },
        ...(method === "POST"
          ? { body: JSON.stringify({ address: "GFOO" }) }
          : {}),
      });
      const remaining = response.headers.get("x-ratelimit-remaining");
      expect(remaining).toMatch(/^\d+$/);
      return {
        status: response.status,
        remaining: Number(remaining),
        body: await response.text(),
      };
    };

    let server: Awaited<ReturnType<typeof getDevServer>>;
    let baseUrl: string;
    let fetchSpy: jest.SpyInstance;
    beforeEach(async () => {
      fetchSpy = jest
        .spyOn(OnrampHelpers, "fetchOnrampSessionToken")
        .mockResolvedValue({ data: { token: "token" }, error: null });
      server = await getDevServer();
      baseUrl = `http://localhost:${(server?.server?.address() as any).port}/api/v1`;
    });
    afterEach(async () => {
      fetchSpy.mockRestore();
      await server.close();
    });

    it("puts forwarded values that are not IPs in one shared bucket", async () => {
      const first = await send("not-an-ip-1");
      const second = await send("not-an-ip-2");
      expect(second.remaining).toEqual(first.remaining - 1);
    });

    it("puts IPv6 zone IDs in the shared bucket", async () => {
      const first = await send("2001:db8::1%r1");
      const second = await send("2001:db8::1%r2");
      expect(second.remaining).toEqual(first.remaining - 1);
    });

    it("keeps separate buckets for distinct valid IPs", async () => {
      const first = await send("203.0.113.1");
      const second = await send("203.0.113.2");
      expect(second.remaining).toEqual(first.remaining);
    });

    it.each([
      ["2001:db8::1", "2001:DB8:0::1"],
      ["203.0.113.5", "::ffff:203.0.113.5"],
      ["::1.2.3.4", "::102:304"],
    ])("shares one bucket between %s and %s", async (a, b) => {
      const first = await send(a);
      const second = await send(b);
      expect(second.remaining).toEqual(first.remaining - 1);
    });

    it("applies the shared bucket to the /onramp/token route limit", async () => {
      const first = await send("not-an-ip-1", "POST", "/onramp/token");
      const second = await send("not-an-ip-2", "POST", "/onramp/token");
      expect(second.remaining).toEqual(first.remaining - 1);
    });

    it.each(["not-an-ip", "203.0.113.5:443", "2001:db8::1%r1"])(
      "returns 400 from /onramp/token without calling Coinbase for %s",
      async (xff) => {
        const { status, body } = await send(xff, "POST", "/onramp/token");
        expect(status).toEqual(400);
        expect(JSON.parse(body).error).toEqual(
          "Could not determine client IP for Coinbase session binding",
        );
        expect(fetchSpy).not.toHaveBeenCalled();
      },
    );
  });

  describe("/simulate-token-transfer", () => {
    const simResponse = "simulated xdr";
    const preparedTransactionXdr = "assembled tx xdr";
    const contractId =
      "CCWAMYJME4H5CKG7OLXGC2T4M6FL52XCZ3OQOAV6LL3GLA4RO4WH3ASP";

    beforeEach(() => {
      jest
        .spyOn(StellarHelpers, "getSdk")
        .mockImplementation((_networkPassphrase: Networks) => {
          return {
            BASE_FEE: "100",
            TimeoutInfinite: 0,
            Address: class {
              constructor(_address: string) {}
              toScVal() {
                return {};
              }
            },
            XdrLargeInt: class {
              constructor(_type: string, _value: string) {}
              toI128() {
                return {};
              }
            },
            TransactionBuilder: class {
              constructor(_account: any, _opts: any) {}
              addOperation(_op: any) {
                return this;
              }
              setTimeout(_t: any) {
                return this;
              }
              addMemo(_t: any) {
                return this;
              }
              build() {
                return "mock-raw-tx";
              }
            },
            Contract: class {
              constructor(_contractId: string) {}
              call(_method: string, ..._args: any[]) {
                return {};
              }
            },
            Memo: {
              text: (_t: string) => ({}),
            },
            rpc: {
              Server: class {
                constructor(_url: string, _opts?: any) {}
                getAccount(_key: string) {
                  return Promise.resolve({});
                }
                simulateTransaction(_tx: any) {
                  return Promise.resolve(simResponse);
                }
              },
              assembleTransaction: (_tx: any, _simResponse: any) => {
                return {
                  build: () => ({
                    toXdr: () => preparedTransactionXdr,
                    operations: [{ type: "payment" }],
                  }),
                };
              },
            },
          } as any;
        });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    const simulateTransfer = async ({
      destination = pubKey,
      network_passphrase = Networks.TESTNET as string,
      amount = "1000000" as string | number,
    } = {}) => {
      const server = await getDevServer();
      const url = new URL(
        `http://localhost:${
          (server?.server?.address() as any).port
        }/api/v1/simulate-token-transfer`,
      );
      const response = await fetch(url.href, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          address: contractId,
          pub_key: pubKey,
          memo: "",
          params: {
            publicKey: pubKey,
            destination,
            amount,
          },
          network_passphrase,
        }),
      });
      await server.close();
      return response;
    };

    it("can simulate a token transfer", async () => {
      const response = await simulateTransfer();
      const data = await response.json();

      expect(response.status).toEqual(200);
      expect(data.simulationResponse).toEqual(simResponse);
      expect(data.preparedTransaction).toEqual(preparedTransactionXdr);
    });

    it("returns an error for an unknown network passphrase", async () => {
      const response = await simulateTransfer({
        network_passphrase: "unknown-passphrase",
      });
      expect(response.status).toEqual(400);
    });

    it("accepts a muxed-contract (W) destination", async () => {
      const response = await simulateTransfer({
        destination: muxedContractFixture.muxed,
      });
      expect(response.status).toEqual(200);
    });

    it("rejects a destination that is not a G, M, C or W address", async () => {
      const response = await simulateTransfer({
        destination: "not-an-address",
      });
      expect(response.status).toEqual(400);
      expect(await response.text()).toContain(
        ERROR.INVALID_TRANSFER_DESTINATION,
      );
    });

    it("accepts an amount sent as a JSON number", async () => {
      const response = await simulateTransfer({ amount: 1000000 });
      expect(response.status).toEqual(200);
    });

    it("rejects an amount longer than an i128 can hold before parsing it", async () => {
      const response = await simulateTransfer({ amount: "9".repeat(40) });
      expect(response.status).toEqual(400);
      expect(await response.text()).toContain(ERROR.INVALID_TRANSFER_AMOUNT);
    });

    it("rejects a 39 digit amount above the i128 max", async () => {
      const response = await simulateTransfer({ amount: "9".repeat(39) });
      expect(response.status).toEqual(400);
      expect(await response.text()).toContain(ERROR.INVALID_TRANSFER_AMOUNT);
    });

    it.each(["1.5", "-1", "1e21", "abc", ""])(
      "rejects a non-integer amount %p",
      async (amount) => {
        const response = await simulateTransfer({ amount });
        expect(response.status).toEqual(400);
        expect(await response.text()).toContain(ERROR.INVALID_TRANSFER_AMOUNT);
      },
    );
  });
});
