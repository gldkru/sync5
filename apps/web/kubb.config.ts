import { defineConfig } from "@kubb/core";
import { pluginOas } from "@kubb/plugin-oas";
import { pluginTs } from "@kubb/plugin-ts";
import { pluginReactQuery } from "@kubb/plugin-react-query";
import { pluginClient } from "@kubb/plugin-client";

export default defineConfig({
  root: ".",
  input: {
    path: "http://localhost:4000/api/openapi.json",
  },
  output: {
    path: "./src/api/generated",
    clean: true,
  },
  plugins: [
    pluginOas(),
    pluginTs({
      output: {
        path: "./types",
      },
    }),
    pluginClient({
      output: {
        path: "./clients",
      },
      client: "fetch",
      baseURL: "http://localhost:4000",
    }),
    pluginReactQuery({
      output: {
        path: "./hooks",
      },
      client: {
        importPath: "../clients/client",
      },
      query: {
        methods: ["get"],
        importPath: "@tanstack/react-query",
      },
      mutation: {
        methods: ["post", "put", "patch", "delete"],
        importPath: "@tanstack/react-query",
      },
    }),
  ],
});
