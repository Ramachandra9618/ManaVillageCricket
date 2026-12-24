import { Controller, Get, Header, Param, ParseIntPipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/auth-context';
import { INDIAN_STATES } from './indian-states';
import { ReferenceService } from './reference.service';

// Reference lists change a few times a year; let browsers and the app cache them for a day.
const CACHE = 'public, max-age=86400';

@ApiTags('reference')
@Controller('reference')
export class ReferenceController {
  constructor(private readonly reference: ReferenceService) {}

  @Public()
  @Get('states')
  @Header('Cache-Control', CACHE)
  @ApiOperation({ summary: 'Indian States and Union Territories (codes used by village registration)' })
  states() {
    return INDIAN_STATES.map(({ code, name, type }) => ({ code, name, type }));
  }

  @Public()
  @Get('states/:stateCode/districts')
  @Header('Cache-Control', CACHE)
  @ApiOperation({ summary: 'Districts of a state (Local Government Directory), sorted by name' })
  districts(@Param('stateCode') stateCode: string) {
    return this.reference.districts(stateCode.toUpperCase());
  }

  @Public()
  @Get('districts/:districtCode/mandals')
  @Header('Cache-Control', CACHE)
  @ApiOperation({ summary: 'Mandals / taluks / tehsils of a district (Local Government Directory), sorted by name' })
  mandals(@Param('districtCode', ParseIntPipe) districtCode: number) {
    return this.reference.mandals(districtCode);
  }
}
