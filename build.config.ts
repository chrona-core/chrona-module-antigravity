export const buildConfig = {
  "steps": [
    {
      "type": "bun",
      "target": "linux-x64",
      "toolchain": "1.4.5",
      "entry": "runtime.ts",
      "inputs": [
        "acp.ts",
        "application.ts",
        "bun.lock",
        "driver.ts",
        "package.json",
        "runtime.ts",
        "schema.ts"
      ],
      "outputs": ["index.ts"]
    },
    {
      "type": "bun",
      "target": "linux-x64",
      "toolchain": "1.4.5",
      "entry": "material-test.ts",
      "inputs": [
        "bun.lock",
        "material-test.ts",
        "package.json",
        "schema.ts"
      ],
      "outputs": ["test-entry.ts"]
    }
  ],
  "assets": [
    {
      "path": "native-plugin/chrona-turn/bridge.mjs",
      "sha256": "01efc05c2cc88b8f5e6815008eb8299143c6ca361530f5b76684fee97409eae6"
    },
    {
      "path": "native-plugin/chrona-turn/hooks.json",
      "sha256": "5d86c0bc5e54d434aaf2739b0e5b15bbd21a29794b057a7da76e47757c54cb7b"
    },
    {
      "path": "native-plugin/chrona-turn/mcp_config.json",
      "sha256": "7560266ad73ae411f758e7f3adfe221965fd0aa1bef72af911e016d9c8b66727"
    },
    {
      "path": "native-plugin/chrona-turn/plugin.json",
      "sha256": "118ec142f65abcd717616f561ecbfb179e0fcfe92a657278556faffa9034956d"
    },
    {
      "path": "THIRD-PARTY-NOTICES.txt",
      "sha256": "8f7b38011014052e492f8e2040c121e72df58d570f314b6f9674cbc056def906"
    }
  ]
};
