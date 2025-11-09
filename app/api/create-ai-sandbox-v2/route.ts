import { NextResponse } from 'next/server';
import { SandboxFactory } from '@/lib/sandbox/factory';
// SandboxProvider type is used through SandboxFactory
import type { SandboxState } from '@/types/sandbox';
import { sandboxManager } from '@/lib/sandbox/sandbox-manager';

// Store active sandbox globally
declare global {
  var activeSandboxProvider: any;
  var sandboxData: any;
  var existingFiles: Set<string>;
  var sandboxState: SandboxState;
  var sandboxCreationInProgress: boolean;
  var sandboxCreationPromise: Promise<any> | null;
}

export async function POST() {
  try {
    // If a creation is already in progress, wait for it
    if (global.sandboxCreationInProgress && global.sandboxCreationPromise) {
      console.log('[create-ai-sandbox-v2] Creation in progress, awaiting existing promise...');
      const existing = await global.sandboxCreationPromise;
      return NextResponse.json(existing);
    }

    // If we already have an active sandbox, return it
    const existingProvider = sandboxManager.getActiveProvider() || global.activeSandboxProvider;
    if (existingProvider && global.sandboxData) {
      console.log('[create-ai-sandbox-v2] Returning existing active sandbox');
      return NextResponse.json({
        success: true,
        sandboxId: global.sandboxData.sandboxId,
        url: global.sandboxData.url,
        provider: existingProvider.getSandboxInfo()?.provider,
        message: 'Sandbox already active'
      });
    }

    // Begin creation and share promise to dedupe concurrent requests
    global.sandboxCreationInProgress = true;
    global.sandboxCreationPromise = (async () => {
      console.log('[create-ai-sandbox-v2] Creating sandbox...');

      // Clean up all existing sandboxes
      console.log('[create-ai-sandbox-v2] Cleaning up existing sandboxes...');
      await sandboxManager.terminateAll();

      // Also clean up legacy global state
      if (global.activeSandboxProvider) {
        try {
          await global.activeSandboxProvider.terminate();
        } catch (e) {
          console.error('Failed to terminate legacy global sandbox:', e);
        }
        global.activeSandboxProvider = null;
      }

      // Clear existing files tracking
      if (global.existingFiles) {
        global.existingFiles.clear();
      } else {
        global.existingFiles = new Set<string>();
      }

      // Create new sandbox using factory
      const provider = SandboxFactory.create();
      const sandboxInfo = await provider.createSandbox();

      console.log('[create-ai-sandbox-v2] Setting up Vite React app...');
      await provider.setupViteApp();

      // Register with sandbox manager
      sandboxManager.registerSandbox(sandboxInfo.sandboxId, provider);

      // Also store in legacy global state for backward compatibility
      global.activeSandboxProvider = provider;
      global.sandboxData = {
        sandboxId: sandboxInfo.sandboxId,
        url: sandboxInfo.url,
      };

      // Initialize sandbox state
      global.sandboxState = {
        fileCache: {
          files: {},
          lastSync: Date.now(),
          sandboxId: sandboxInfo.sandboxId,
        },
        sandbox: provider,
        sandboxData: {
          sandboxId: sandboxInfo.sandboxId,
          url: sandboxInfo.url,
        },
      };

      console.log('[create-ai-sandbox-v2] Sandbox ready at:', sandboxInfo.url);

      return {
        success: true,
        sandboxId: sandboxInfo.sandboxId,
        url: sandboxInfo.url,
        provider: sandboxInfo.provider,
        message: 'Sandbox created and Vite React app initialized',
      };
    })();

    const result = await global.sandboxCreationPromise;
    return NextResponse.json(result);
  } catch (error) {
    console.error('[create-ai-sandbox-v2] Error:', error);

    // Clean up on error
    await sandboxManager.terminateAll();
    if (global.activeSandboxProvider) {
      try {
        await global.activeSandboxProvider.terminate();
      } catch (e) {
        console.error('Failed to terminate sandbox on error:', e);
      }
      global.activeSandboxProvider = null;
    }

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Failed to create sandbox',
        details: error instanceof Error ? error.stack : undefined,
      },
      { status: 500 }
    );
  } finally {
    global.sandboxCreationInProgress = false;
    global.sandboxCreationPromise = null;
  }
}
