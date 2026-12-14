import { Controller, Get } from "@nestjs/common";
import { AppService, type HealthStatus, type ServerInfo } from "./app.service.js";

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getInfo(): ServerInfo {
    return this.appService.getInfo();
  }

  @Get("health")
  getHealth(): HealthStatus {
    return this.appService.getHealth();
  }
}
