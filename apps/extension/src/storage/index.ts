import type * as vscode from "vscode";

export const repositories = new WeakMap<
  vscode.ExtensionContext,
  {
    readonly error?: string;
    has(key: string): boolean;
    get(key: string, fallback: any): any;
    set(key: string, value: any): Promise<boolean>;
    update(key: string, change: (value: any) => any): Promise<boolean>;
  }
>();

const writeFailures = new WeakMap<vscode.ExtensionContext, string>();

export async function trackStorageWrite(
  context: vscode.ExtensionContext,
  write: () => Promise<boolean>,
) {
  try {
    const saved = await write();
    if (saved) {
      writeFailures.delete(context);
    }
    return saved;
  } catch (error) {
    writeFailures.set(
      context,
      error instanceof Error ? error.message : String(error),
    );
    return false;
  }
}

const repositoryFor = (context: vscode.ExtensionContext) => {
  const repository = repositories.get(context);
  if (!repository) {
    throw new Error("Storage repository has not been initialized");
  }
  return repository;
};

export const hasStoredData = (context: vscode.ExtensionContext, key: string) =>
  repositoryFor(context).has(key);

export const readStoredData = (
  context: vscode.ExtensionContext,
  key: string,
  defaultValue = {},
) => repositoryFor(context).get(key, defaultValue);

export const writeStoredData = async (
  context: vscode.ExtensionContext,
  key: string,
  value: any,
) => trackStorageWrite(context, () => repositoryFor(context).set(key, value));

export const updateStoredData = (
  context: vscode.ExtensionContext,
  key: string,
  change: (value: any) => any,
) =>
  trackStorageWrite(context, () => repositoryFor(context).update(key, change));

export const getStorageError = (context: vscode.ExtensionContext) =>
  writeFailures.get(context) ?? repositories.get(context)?.error;
