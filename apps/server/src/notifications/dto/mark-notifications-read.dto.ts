import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, Matches } from "class-validator";
import { NOTIFICATION_KEY_PATTERN } from "../notifications.service.js";

export class MarkNotificationsReadDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @Matches(NOTIFICATION_KEY_PATTERN, { each: true, message: "Each key must be a notification key." })
  keys!: string[];
}
