-- Remembers each character's /played time so aethernal.net can show it. The game only tells the
-- logged-in character its own playtime, so this asks quietly on entering the world and adds the
-- session at logout.
-- The game writes AethernalPlayedDB to disk on logout or /reload; the installer's sync script sends it.

local frame = CreateFrame("Frame")
local played, at -- seconds from the game's last answer, and GetTime() when it came
local muted = {}

local function save()
  if not played then return end
  AethernalPlayedDB = AethernalPlayedDB or {}
  AethernalPlayedDB[UnitGUID("player")] = {
    name = UnitName("player"),
    played = math.floor(played + GetTime() - at),
    updated = time(),
  }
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

frame:RegisterEvent("PLAYER_ENTERING_WORLD")
frame:RegisterEvent("TIME_PLAYED_MSG")
frame:RegisterEvent("PLAYER_LOGOUT")
frame:SetScript("OnEvent", function(_, event, ...)
  if event == "PLAYER_ENTERING_WORLD" then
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
