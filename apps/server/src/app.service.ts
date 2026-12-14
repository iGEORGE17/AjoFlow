import { Injectable } from "@nestjs/common";

export interface ServerInfo {
  name: string;
  service: string;
  status: "ok";
  timestamp: string;
}

export interface HealthStatus {
  status: "ok";
  service: string;
  uptime: number;
  timestamp: string;
}

@Injectable()
export class AppService {
  getInfo(): ServerInfo {
    return {
      name: "AjoFlow API",
      service: "server",
      status: "ok",
      timestamp: new Date().toISOString(),
    };
  }

  getHealth(): HealthStatus {
    return {
      status: "ok",
      service: "server",
      uptime: Math.round(process.uptime() * 100) / 100,
      timestamp: new Date().toISOString(),
    };
  }
}
