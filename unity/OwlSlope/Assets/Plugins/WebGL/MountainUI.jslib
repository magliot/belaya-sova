mergeInto(LibraryManager.library, {
  MountainCratePickup: function(slot,distance){
    if(window.onMountainCratePickup)window.onMountainCratePickup(slot,distance);
  },
  MountainState: function (json) {
    if (window.onMountainState) window.onMountainState(JSON.parse(UTF8ToString(json)));
  }
});
