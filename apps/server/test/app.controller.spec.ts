import "reflect-metadata";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Test } from "@nestjs/testing";
import { AppController } from "../src/app.controller.js";
import { AppService } from "../src/app.service.js";

describe("AppController", () => {
  it("returns service info from getInfo()", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    const appController = moduleRef.get(AppController);
    const info = appController.getInfo();

    assert.equal(info.name, "AjoFlow API");
    assert.equal(info.service, "server");
    assert.equal(info.status, "ok");
    assert.ok(Date.parse(info.timestamp) > 0);
  });

  it("returns health status from getHealth()", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    const appController = moduleRef.get(AppController);
    const health = appController.getHealth();

    assert.equal(health.status, "ok");
    assert.equal(health.service, "server");
    assert.equal(typeof health.uptime, "number");
    assert.ok(health.uptime >= 0);
  });
});
