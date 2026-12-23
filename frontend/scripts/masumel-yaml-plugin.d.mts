// masumel-yaml-plugin.mjs の型定義(vite.config.ts と vitest.config.ts から読み込む)
import type { Plugin } from 'vite'
export declare function masumelYamlPlugin(): Plugin
export declare function masumelStandardCheckPlugin(): Plugin
export declare function checkStandardTrees(files?: Record<string, URL | string>): Promise<void>
