import { ArrayMaxSize, IsArray, IsIn } from "class-validator";
import { NOTIFICATION_TOPICS, type NotificationTopic } from "../notifications.service.js";

export class NotificationPreferencesDto {
  /** Categories to leave out of the feed. */
  @IsArray()
  @ArrayMaxSize(10)
  @IsIn(Object.keys(NOTIFICATION_TOPICS), { each: true })
  muted!: NotificationTopic[];
}
