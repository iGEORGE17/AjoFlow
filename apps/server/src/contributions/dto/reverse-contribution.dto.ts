import { IsOptional, IsString } from "class-validator";

export class ReverseContributionDto {
  @IsOptional()
  @IsString()
  reason?: string;
}
