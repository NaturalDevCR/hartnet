"""Native entities for the independent HartNet Art-Net engine."""

from datetime import timedelta

import probatio
from aiohttp import ClientError, ClientResponseError
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import ATTR_CONFIG_ENTRY_ID
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import service
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import HartNetClient

DOMAIN = "hartnet"
PLATFORMS = ["light", "number", "select", "switch"]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

_CUE_ID = probatio.All(str, probatio.Match(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}\Z"))
_ENTRY = {probatio.Optional(ATTR_CONFIG_ENTRY_ID): str}
_ACTIONS = {
    "recall_position": {
        probatio.Optional("plan"): _CUE_ID,
        probatio.Required("position"): _CUE_ID,
        probatio.Optional("transition", default=1): probatio.All(
            probatio.Coerce(float), probatio.Range(min=0, max=999)
        ),
    },
    "play_program": {probatio.Optional("plan"): _CUE_ID, probatio.Required("program"): _CUE_ID},
    "stop_program": {},
}


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register actions once. Resolve the current entry whenever an action runs."""
    for action, fields in _ACTIONS.items():
        hass.services.async_register(DOMAIN, action, _motion, probatio.Schema({**_ENTRY, **fields}))
    return True


async def _motion(call: ServiceCall) -> None:
    body = dict(call.data)
    entry = service.async_get_config_entry(call.hass, DOMAIN, body.pop(ATTR_CONFIG_ENTRY_ID, None))
    coordinator = entry.runtime_data
    path = "motion/stop"
    if call.service != "stop_program":
        if not (signature := coordinator.data.get("motion_signature")):
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="motion_unavailable")
        path = "motion/recall"
        body["signature"] = signature
    try:
        await coordinator.client.request(path, body)
    except (ClientError, TimeoutError, ValueError) as err:
        if isinstance(err, ClientResponseError) and err.status == 400:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="motion_rejected"
            ) from err
        raise HomeAssistantError(translation_domain=DOMAIN, translation_key="motion_failed") from err
    # Motion responses contain playback status only. Read the new light and axis targets.
    await coordinator.async_refresh()


class HartNetCoordinator(DataUpdateCoordinator):
    def __init__(self, hass, entry):
        import logging

        super().__init__(
            hass,
            logging.getLogger(__name__),
            config_entry=entry,
            name="HartNet",
            update_interval=timedelta(seconds=2),
        )
        self.client = HartNetClient(async_get_clientsession(hass), **entry.data)

    async def _async_update_data(self):
        try:
            return await self.client.request("state")
        except (ClientError, TimeoutError, ValueError) as err:
            raise UpdateFailed("Could not connect to the HartNet app") from err

    async def command(self, fixture_id, command):
        try:
            state = await self.client.request(f"fixtures/{fixture_id}/command", command)
        except (ClientError, TimeoutError, ValueError) as err:
            raise HomeAssistantError("The HartNet app rejected the command") from err
        self.async_set_updated_data(state)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    coordinator = HartNetCoordinator(hass, entry)
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
