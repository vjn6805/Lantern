import fs from "node:fs/promises";
import path from "node:path";
import { env } from "./env.ts";

export interface Storage {
  put(key: string, data: Uint8Array, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

class LocalStorage implements Storage {
  constructor(private readonly root: string) {}
  private resolve(key: string): string {
    const target = path.resolve(this.root, key);
    const rootAbs = path.resolve(this.root);
    if (!target.startsWith(rootAbs)) throw new Error("Invalid storage key");
    return target;
  }
  async put(key: string, data: Uint8Array): Promise<void> {
    const file = this.resolve(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
  }
  async get(key: string): Promise<Buffer> {
    return fs.readFile(this.resolve(key));
  }
  async delete(key: string): Promise<void> {
    await fs.rm(this.resolve(key), { force: true });
  }
}

class S3Storage implements Storage {
  private clientPromise: Promise<any> | null = null;
  private async client(): Promise<any> {
    if (!this.clientPromise) {
      this.clientPromise = import("@aws-sdk/client-s3").then((mod) => {
        return new mod.S3Client({
          region: env.s3.region,
          endpoint: env.s3.endpoint || undefined,
          forcePathStyle: Boolean(env.s3.endpoint),
          credentials: {
            accessKeyId: env.s3.accessKey,
            secretAccessKey: env.s3.secretKey,
          },
        });
      });
    }
    return this.clientPromise;
  }
  async put(key: string, data: Uint8Array, contentType = "application/octet-stream"): Promise<void> {
    const { PutObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await this.client();
    await client.send(new PutObjectCommand({ Bucket: env.s3.bucket, Key: key, Body: data, ContentType: contentType }));
  }
  async get(key: string): Promise<Buffer> {
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await this.client();
    const res = await client.send(new GetObjectCommand({ Bucket: env.s3.bucket, Key: key }));
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }
  async delete(key: string): Promise<void> {
    const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await this.client();
    await client.send(new DeleteObjectCommand({ Bucket: env.s3.bucket, Key: key }));
  }
}

let cached: Storage | null = null;

export function getStorage(): Storage {
  if (cached) return cached;
  cached =
    env.storageDriver === "s3"
      ? new S3Storage()
      : new LocalStorage(path.resolve(process.cwd(), env.storageLocalDir));
  return cached;
}

export function setStorage(storage: Storage): void {
  cached = storage;
}

export class MemoryStorage implements Storage {
  private map = new Map<string, Buffer>();
  async put(key: string, data: Uint8Array): Promise<void> {
    this.map.set(key, Buffer.from(data));
  }
  async get(key: string): Promise<Buffer> {
    const v = this.map.get(key);
    if (!v) throw new Error(`Object not found: ${key}`);
    return v;
  }
  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }
}
