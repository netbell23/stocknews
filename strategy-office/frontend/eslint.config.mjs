import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // API JSON 은 서버(Pydantic)가 형식을 보장하므로 화면 코드에서는 any 를 허용한다.
    // 로그인/로그아웃·401 은 상태를 비우기 위해 의도적으로 전체 페이지 이동(location.href)을 쓴다.
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@next/next/no-location-assign-relative-destination": "off",
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
