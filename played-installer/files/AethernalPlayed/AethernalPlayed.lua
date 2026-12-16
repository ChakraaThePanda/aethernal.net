-- Remembers each character's /played time, and its money if the player chose to share it, so
-- aethernal.net can show them. The game only tells the logged-in character its own playtime, so
-- this asks quietly on entering the world and adds the session at logout.
-- The game writes AethernalPlayedDB to disk on logout or /reload; the installer's sync script sends it.
-- What to share is picked in the game's AddOns options (AethernalPlayedSettings, for the whole account).

local ADDON = ...
local DEFAULTS = { played = true, money = false, minimap = true }
local frame = CreateFrame("Frame")
local played, at -- seconds from the game's last answer, and GetTime() when it came
-- Money as of the last change. The game already reports 0 by logout, so it's noted while playing.
local money
local muted = {}
local optionsID

-- Writes what this character shares. A field left out clears it on the site. If the game never
-- answered this session, the last known time stands.
local function save()
  AethernalPlayedDB = AethernalPlayedDB or {}
  local guid = UnitGUID("player")
  local old = AethernalPlayedDB[guid]
  local entry = { name = UnitName("player"), updated = time() }
  if AethernalPlayedSettings.played then
    entry.played = played and math.floor(played + GetTime() - at) or (old and old.played)
  end
  if AethernalPlayedSettings.money then entry.money = money or (old and old.money) end
  AethernalPlayedDB[guid] = entry
end

-- Chat frames print the answer, so they stop listening until it arrives (or 10 seconds pass).
local function unmute()
  for _, chat in ipairs(muted) do chat:RegisterEvent("TIME_PLAYED_MSG") end
  wipe(muted)
end

local function request()
  for i = 1, NUM_CHAT_WINDOWS do
    local chat = _G["ChatFrame" .. i]
    if chat and chat:IsEventRegistered("TIME_PLAYED_MSG") then
      chat:UnregisterEvent("TIME_PLAYED_MSG")
      muted[#muted + 1] = chat
    end
  end
  RequestTimePlayed()
  C_Timer.After(10, unmute)
end

local function openOptions()
  if optionsID then Settings.OpenToCategory(optionsID) end
end

-- The addon's entry in the minimap's addon menu (only some game versions have that menu), which
-- opens the options.
local entry = {
  text = "Aethernal Played",
  icon = "Interface\\AddOns\\AethernalPlayed\\icon",
  notCheckable = true,
  func = openOptions,
}
local function showInMinimapMenu(show)
  local menu = AddonCompartmentFrame
  if not (menu and menu.registeredAddons) then return end
  local index = tIndexOf(menu.registeredAddons, entry)
  if show and not index then
    menu:RegisterAddon(entry)
  elseif not show and index then
    table.remove(menu.registeredAddons, index)
    if menu.UpdateDisplay then menu:UpdateDisplay() end
  end
end

-- The options page, under Options > AddOns.
local function createOptions()
  if not (Settings and Settings.RegisterVerticalLayoutCategory) then return end
  local category = Settings.RegisterVerticalLayoutCategory("Aethernal Played")
  local function checkbox(key, label, tooltip)
    local setting = Settings.RegisterAddOnSetting(category, "AethernalPlayed_" .. key, key,
      AethernalPlayedSettings, "boolean", label, DEFAULTS[key])
    Settings.CreateCheckbox(category, setting, tooltip)
    return setting
  end
  checkbox("played", "Share Time Played",
    "Show your characters' /played time on aethernal.net. The site updates after you log out or /reload.")
  checkbox("money", "Share Money",
    "Show how much money each character carries on aethernal.net. Anyone visiting the site can see it. The site updates after you log out or /reload.")
  if AddonCompartmentFrame then
    checkbox("minimap", "Show in Minimap Addon Menu",
      "List Aethernal Played in the minimap's addon menu, as a shortcut to these options."
    ):SetValueChangedCallback(function(_, show) showInMinimapMenu(show) end)
  end
  Settings.RegisterAddOnCategory(category)
  optionsID = category:GetID()
end

frame:RegisterEvent("ADDON_LOADED")
frame:RegisterEvent("PLAYER_ENTERING_WORLD")
frame:RegisterEvent("TIME_PLAYED_MSG")
frame:RegisterEvent("PLAYER_MONEY")
frame:RegisterEvent("PLAYER_LOGOUT")
frame:SetScript("OnEvent", function(_, event, ...)
  if event == "ADDON_LOADED" then
    if ... ~= ADDON then return end
    AethernalPlayedSettings = AethernalPlayedSettings or {}
    for key, value in pairs(DEFAULTS) do
      if AethernalPlayedSettings[key] == nil then AethernalPlayedSettings[key] = value end
    end
    createOptions()
    showInMinimapMenu(AethernalPlayedSettings.minimap)
    frame:UnregisterEvent("ADDON_LOADED")
  elseif event == "PLAYER_MONEY" then
    money = GetMoney()
  elseif event == "PLAYER_ENTERING_WORLD" then
    money = GetMoney()
    -- Also fires on every loading screen; only ask on login or /reload.
    local isLogin, isReload = ...
    if not (isLogin or isReload) then return end
    request()
    -- Ask once more if the game didn't answer.
    C_Timer.After(5, function() if not played then request() end end)
  elseif event == "TIME_PLAYED_MSG" then
    played, at = ..., GetTime()
    save()
    C_Timer.After(0, unmute)
  else -- PLAYER_LOGOUT, also fired by /reload
    save()
  end
end)
