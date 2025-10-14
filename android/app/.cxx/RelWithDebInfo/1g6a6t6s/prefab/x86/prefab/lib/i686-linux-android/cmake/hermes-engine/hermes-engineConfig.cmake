if(NOT TARGET hermes-engine::libhermes)
add_library(hermes-engine::libhermes SHARED IMPORTED)
set_target_properties(hermes-engine::libhermes PROPERTIES
    IMPORTED_LOCATION "/Users/abdussamad/.gradle/caches/8.13/transforms/64463d327cb8650ce907bfb240c175df/transformed/hermes-android-0.79.2-release/prefab/modules/libhermes/libs/android.x86/libhermes.so"
    INTERFACE_INCLUDE_DIRECTORIES "/Users/abdussamad/.gradle/caches/8.13/transforms/64463d327cb8650ce907bfb240c175df/transformed/hermes-android-0.79.2-release/prefab/modules/libhermes/include"
    INTERFACE_LINK_LIBRARIES ""
)
endif()

